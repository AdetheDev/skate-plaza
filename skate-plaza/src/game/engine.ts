import {
  AgXToneMapping, Color, DirectionalLight, FogExp2, HalfFloatType, LoadingManager, Material, Mesh, Object3D, PCFShadowMap, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { loadAssets, type Assets } from './assets';
import { SkateAudio } from './audio';
import { ChaseCamera } from './camera';
import { loadCity, type District } from './city';
import { isTouch } from './device';
import { Director, nextMission, readSave, writeSave, type Save } from './director';
import { Effects } from './effects';
import { FINISH, LensPass } from './lens';
import { clock, createSky, night, skaterLight, SUN_DIRECTION, SUN_IRRADIANCE, keyLight } from './materials';
import { DEFAULT_KEYS, plain, type Action, type Keys, type PadLayout } from './keys';
import { Meteors } from './meteors';
import { CastLibrary, makeBody, Person, type Body } from './people';
import { SkatePhysics, STEP, type Mover } from './physics';
import { loadPlaza } from './plaza';
import { placeProps, PropLibrary } from './props';
import { BOARDS, PLACES, RIDERS, setup, type BoardId, type RiderId, type WorldId } from './roster';
import { Skater } from './skater';
import { MISSIONS, NPCS, type Line, type Mission, type Npc } from './story';
import { StormRun } from './storm';
import { HELMET, SmearPass } from './storm-lens';
import { storm } from './storm-world';
import { createMaterials, type Materials } from './textures';
import { StreetLife } from './traffic';
import type { GameCallbacks, HudState, InputState, Phase, PressAction } from './types';
import { newGroundHit } from './world';

const MAX_DT = 0.05;
const HUD_INTERVAL = 0.1;
const STILL = { left: false, right: false, tuck: false, brake: false, hop: false };

type Held = 'push' | 'brake' | 'left' | 'right' | 'spinLeft' | 'spinRight' | 'jump' | 'run';
const HOLD: ReadonlySet<Action> = new Set<Held>(['push', 'brake', 'left', 'right', 'spinLeft', 'spinRight', 'jump', 'run']);
const PRESS: ReadonlySet<Action> = new Set<PressAction>(['jump', 'push', 'brake', 'kickflip', 'heelflip', 'shuvit', 'fsShuvit', 'walk']);

/** Where the menus look: camera, then what it looks at. */
const VIEWS: Record<WorldId, { from: [number, number, number]; at: [number, number, number]; to: [number, number, number]; rider: [number, number, number] }> = {
  lagos: { from: [-3.2, 1.35, 52], to: [-1.2, 1.7, 44], at: [-9, 3.4, 6], rider: [-20.5, 30.5, -0.62] },
  newyork: { from: [2.2, 1.3, 40], to: [0.2, 1.75, 31], at: [-1.6, 4.4, -12], rider: [15.6, -36.5, -0.7] },
  plaza: { from: [3.6, 1.5, 7.4], to: [1.8, 1.7, 6.2], at: [-0.6, 1.0, -4], rider: [2.4, 6.4, -0.75] },
};

export interface EngineOptions {
  /** 'auto' lowers resolution and shadow detail if the frame rate suffers. */
  quality?: 'auto' | 'high';
  /** Where public/assets is served from. */
  assetBase?: string;
}
export interface Settings { volume: number; sensitivity: number; quality: 'auto' | 'high' | 'low'; subtitles: boolean; motion: boolean; keys: Keys; pads: PadLayout }
interface Cast { npc: Npc; person: Person; mover: Mover }

export class SkateEngine {
  private readonly renderer: WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly scene = new Scene();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly lens: LensPass;
  private readonly finish: ShaderPass;
  private readonly helmet: ShaderPass; private readonly smear: SmearPass;
  private storm: StormRun | null = null;
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly fog = new FogExp2(new Color(1, 0.86, 0.72), 0.0062);
  private readonly pmrem: PMREMGenerator;
  private readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly materials: Materials;
  private readonly here = { sun: 1, ambient: 2, lamps: 0 };
  private readonly audio = new SkateAudio();
  private readonly cast: CastLibrary;
  private readonly props: PropLibrary;
  readonly meteors = new Meteors();
  readonly input: InputState = { push: false, brake: false, left: false, right: false, spinLeft: false, spinRight: false, jump: false, run: false, pressed: new Set() };

  /* the current place */
  private world: District | null = null;
  worldId: WorldId = 'lagos';
  private envs: { day: WebGLRenderTarget; night: WebGLRenderTarget | null } | null = null;
  private placed: { root: Object3D; dispose(): void } | null = null;
  private life: StreetLife | null = null;
  private people: Cast[] = [];
  physics!: SkatePhysics;
  chase!: ChaseCamera;
  private effects!: Effects;
  private director: Director | null = null;
  private loadId = 0;

  /* the current rider */
  skater: Skater | null = null;
  private body: Body | null = null;
  riderId: RiderId = 'dayo';
  boardId: BoardId = 'marker';
  save: Save = readSave();

  private phase: Phase = 'loading';
  private story = false;
  private view: 'title' | 'rider' | 'board' | 'place' = 'title';
  private viewT = 0; private spin = 0;
  private raf = 0; private last = 0; private acc = 0;
  /** Hit-stop: seconds of frozen simulation left. */
  private freeze = 0;
  private time = 0; private hudClock = 0; private hud: HudState | null = null;
  private slow = 0; private level = isTouch ? 2 : 0;
  private exposure = 0.66;
  /** Skips the slow light adaptation for the first moments after a cut. */
  private cutT = 0;
  private talk: { lines: Line[]; i: number; who: Cast | null; then: () => void; age: number } | null = null;
  private note: HudState['note'] = null; private noteT = 0; private card: HudState['card'] = null; private cardT = 0; private uid = 0;
  private dragging = -1;
  private settings: Settings = { volume: 0.8, sensitivity: 1, quality: 'auto', subtitles: true, motion: true, keys: DEFAULT_KEYS, pads: { size: 1, flip: false, wide: {}, tall: {} } };
  private bound = new Map<string, Action>();
  private readonly pointer = new Vector2(); private readonly tmp = new Vector3(); private readonly tmp2 = new Vector3(); private readonly offset = new Vector3(); private readonly head = new Vector3(); private readonly probe = newGroundHit();
  private readonly ro: ResizeObserver;
  private disposed = false; private stepT = 0;

  /** Loads the shared scans, then builds an empty stage. Resolves to null if `live` turned false meanwhile. */
  static async create(host: HTMLElement, cb: GameCallbacks, options: EngineOptions = {}, live: () => boolean = () => true): Promise<SkateEngine | null> {
    const manager = new LoadingManager(), base = options.assetBase ?? '/assets/';
    const assets = await loadAssets(base, manager), cast = new CastLibrary(base, manager);
    await cast.init();
    if (!live()) { assets.dispose(); return null; }
    return new SkateEngine(host, cb, options, assets, cast, new PropLibrary(base, manager));
  }

  private constructor(private readonly host: HTMLElement, private readonly cb: GameCallbacks, private readonly options: EngineOptions, private readonly assets: Assets, cast: CastLibrary, props: PropLibrary) {
    this.cast = cast; this.props = props;
    // The canvas belongs to the engine, so a remount always gets a fresh context.
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(this.canvas);
    const r = (this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false }));
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = AgXToneMapping;
    r.toneMappingExposure = this.exposure;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    this.pmrem = new PMREMGenerator(r);
    this.materials = createMaterials();
    this.sky = new Mesh(new SphereGeometry(400, 48, 32), createSky(assets.sky));
    this.sky.frustumCulled = false; this.sky.renderOrder = 10;
    this.scene.fog = this.fog;
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
    this.scene.add(s, s.target, this.sky, this.meteors.mesh);
    this.meteors.onFireball = () => { if (this.phase !== 'paused') this.audio.fireball(); };

    this.composer = new EffectComposer(r, new WebGLRenderTarget(4, 4, { type: HalfFloatType }));
    this.bloom = new UnrealBloomPass(new Vector2(4, 4), 0.13, 0.7, 2.6);
    // A stand-in camera until the first place loads; LensPass reads it through a getter.
    this.lens = new LensPass(this.scene, () => this.storm?.camera ?? this.chase.camera);
    if (isTouch) this.lens.focusBlur = this.lens.occlusion = false;
    this.bind(DEFAULT_KEYS);
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    this.smear = new SmearPass(() => this.storm!.camera, this.lens.depth); this.helmet = new ShaderPass(HELMET); this.helmet.enabled = false;
    this.finish = new ShaderPass(FINISH);
    for (const x of [this.lens, this.smear, this.bloom, new OutputPass(), this.finish, this.helmet]) this.composer.addPass(x);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', this.releaseKeys);
    document.addEventListener('visibilitychange', this.onVisibility);
    host.addEventListener('pointerdown', this.onPointerDown);
    host.addEventListener('pointermove', this.onPointerMove);
    host.addEventListener('pointerup', this.onPointerUp);
    host.addEventListener('pointercancel', this.onPointerUp);
    host.addEventListener('wheel', this.onWheel, { passive: false });
  }

  /* ------------------------------ places ------------------------------ */
  /** Loads a place (if it isn't the current one) and leaves the camera on its menu view. */
  async enter(id: WorldId, onProgress: (done: number) => void = () => undefined): Promise<void> {
    if (this.world && this.worldId === id) { onProgress(1); return; }
    const mine = ++this.loadId, base = this.options.assetBase ?? '/assets/', manager = new LoadingManager();
    const total = id === 'plaza' ? 6 : 14; manager.onProgress = (_, n) => onProgress(Math.min(0.96, n / total));
    this.setPhase('loading');
    const next = id === 'plaza' ? await loadPlaza(base, this.assets, this.materials.decals, manager) : await loadCity(id, base, this.assets, manager);
    const props = await placeProps(next.layout, this.props, next.grid, next.open);
    const cars = id === 'plaza' ? null : { sedan: await this.props.load('sedan'), suv: await this.props.load('suv') };
    const npcs = NPCS.filter((n) => n.world === id), bodies = await Promise.all(npcs.map((n) => this.cast.load(n.person)));
    if (this.disposed || mine !== this.loadId) { next.dispose(); props.dispose(); return; }
    this.leave();
    this.world = next; this.worldId = id; this.placed = props;
    this.physics = new SkatePhysics(next.layout);
    this.effects = new Effects(this.materials, this.physics.world);
    this.chase = new ChaseCamera(this.physics.world);
    this.chase.reducedMotion = !this.settings.motion || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.chase.sensitivity = this.settings.sensitivity;
    this.envs = { day: this.pmrem.fromEquirectangular(next.probe), night: next.nightProbe ? this.pmrem.fromEquirectangular(next.nightProbe) : null };
    this.scene.add(next.group, props.root, this.effects.root);
    this.life = new StreetLife(id, next.grid, next.open, (x, z, y) => this.floor(x, z, y), cars, this.props);
    this.life.onHorn = (d) => this.audio.horn(d);
    this.scene.add(this.life.root);
    void this.life.populate(this.cast, this.materials.decals.blob, () => !this.disposed && mine === this.loadId);
    this.people = npcs.map((npc, i) => {
      const person = new Person(bodies[i], this.cast.motion, this.materials.decals.blob), mover: Mover = { x: npc.x, z: npc.z, y: 0, r: 0.26, vx: 0, vz: 0, hard: true, on: !npc.hidden };
      person.root.position.set(npc.x, this.floor(npc.x, npc.z, 3), npc.z); mover.y = person.root.position.y; person.yaw = npc.yaw; person.puppet.play(npc.idle, 0.01); person.root.visible = !npc.hidden;
      this.scene.add(person.root);
      return { npc, person, mover };
    });
    this.physics.movers = [...this.life.movers, ...this.people.map((p) => p.mover)];
    this.director = new Director((x, z) => this.floor(x, z, 3));
    this.director.onNote = (t) => this.say(t);
    this.director.onStep = () => { this.audio.ui('step'); this.pushHud(true); };
    this.director.onDone = (m) => this.finishMission(m);
    this.scene.add(this.director.root);
    this.fog.density = id === 'plaza' ? 0.0085 : 0.0062;
    this.sky.material.uniforms.uHaze.value = id === 'plaza' ? 0 : 1;
    this.lens.focus.set(...(id === 'plaza' ? [9, 46, 2.5] : [32, 160, 1.3]) as [number, number, number]);
    const h = id === 'plaza' ? 2.6 : 9;
    Object.assign(this.sun.shadow.camera, { left: -h, right: h, top: h, bottom: -h, near: 1, far: 40 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = id === 'plaza' ? -0.0012 : -0.0014; this.sun.shadow.normalBias = id === 'plaza' ? 0.006 : 0.012; this.sun.shadow.radius = 2.6;
    if (this.skater) { this.physics.tune = setup(this.riderId, this.boardId); this.physics.footing = RIDERS[this.riderId].footing; }
    this.setNight(false);
    this.resize();
    this.setPhase('menu');
    this.setView('title');
    onProgress(1);
    this.start();
  }
  private leave(): void {
    if (!this.world) return;
    this.scene.remove(this.world.group, this.placed!.root, this.effects.root, this.life!.root, this.director!.root);
    for (const p of this.people) { this.scene.remove(p.person.root); p.person.dispose(); }
    this.people = [];
    disposeTree(this.effects.root); this.life!.dispose(); this.director!.dispose(); this.placed!.dispose(); this.world.dispose(); this.envs!.day.dispose(); this.envs!.night?.dispose();
    this.world = null;
  }
  private floor(x: number, z: number, y: number): number { const g = this.physics.world.groundAt(x, z, y, this.probe); return g.hit ? g.y : 0; }
  get hasNight(): boolean { return !!this.envs?.night; }

  /** Golden hour, or night with the meteor shower. */
  setNight(on: boolean): void {
    on = on && !!this.envs?.night;
    night.value = on ? 1 : 0;
    this.scene.environment = (on ? this.envs!.night! : this.envs!.day).texture;
    const e = SUN_IRRADIANCE, s = this.sun;
    if (on) { s.color.setRGB(0.42, 0.62, 1); s.intensity = 0.62; this.fog.color.setRGB(0.036, 0.034, 0.05); } else { s.color.setRGB(1, e.y / e.x, e.z / e.x); s.intensity = e.x; this.fog.color.setRGB(1, 0.86, 0.72); }
    this.meteors.mesh.visible = on;
    this.life?.setNight(on);
    this.audio.place(this.worldId, on);
    this.exposure = on ? 1.6 : 0.66;
  }
  get isNight(): boolean { return night.value > 0.5; }

  /* ------------------------------- rider ------------------------------- */
  async setRider(id: RiderId): Promise<void> {
    const asset = await this.cast.load(RIDERS[id].person);
    if (this.disposed) return;
    if (this.riderId === id && this.skater) return;
    const old = this.skater, oldBody = this.body;
    this.riderId = id;
    this.body = makeBody(asset, skaterLight);
    this.skater = new Skater(this.materials, this.body, this.cast.motion, RIDERS[id].gait);
    this.skater.rest = RIDERS[id].rest;
    this.scene.add(this.skater.root);
    if (old) this.scene.remove(old.root);
    oldBody?.materials.forEach((m) => m.dispose());
    if (this.world) { this.physics.tune = setup(id, this.boardId); this.physics.footing = RIDERS[id].footing; if (this.phase === 'menu') this.poseForMenu(); }
  }
  setBoard(id: BoardId): void {
    this.boardId = id;
    this.materials.setBoard(id);
    if (this.world) this.physics.tune = setup(this.riderId, id);
  }

  /* -------------------------------- menus ------------------------------ */
  setView(v: SkateEngine['view']): void {
    const from = this.view; this.view = v; this.viewT = from === v ? this.viewT : 0; this.spin = 0;
    this.poseForMenu();
    this.menuShot(v === 'title' || v === 'place' || from === 'title' || from === 'place' ? 0 : 3.2);
  }
  private poseForMenu(): void {
    const [x, z, yaw] = VIEWS[this.worldId].rider;
    this.physics.place(x, z, yaw, true);
    this.physics.events.length = 0;
    if (this.skater) for (let i = 0; i < 12; i++) this.skater.update(0.05, this.physics);
  }
  private menuShot(ease: number): void {
    const V = VIEWS[this.worldId];
    if (this.view === 'title' || this.view === 'place') {
      const t = 0.5 - 0.5 * Math.cos(Math.min(1, this.viewT / 46) * Math.PI);
      this.tmp.set(...V.from).lerp(this.tmp2.set(...V.to), this.chase.reducedMotion ? 0.4 : t);
      this.chase.frame(this.tmp, this.tmp2.set(...V.at), 46, ease);
      return;
    }
    const hand = RIDERS[this.riderId].footing === 'goofy' ? -1 : 1;
    const p = this.physics.pos, b = this.view === 'board', a = V.rider[2] + (b ? hand * 0.95 : -0.22) + this.spin, d = b ? 1.25 : 2.8, y = p.y + (b ? 0.98 : 1.18), side = b ? 0.34 : 0.62;
    // In front of the rider, with room left for the panel.
    this.tmp.set(p.x - Math.sin(a) * d, y, p.z - Math.cos(a) * d);
    this.tmp2.set(p.x + Math.cos(a) * side, p.y + (b ? 0.92 : 0.98), p.z - Math.sin(a) * side);
    this.chase.frame(this.tmp, this.tmp2, b ? 40 : 44, ease);
  }

  /** Starts playing in the current place. */
  play(story: boolean, atNight = false): void {
    this.story = story;
    const s = this.world!.layout.spawn, m = story ? nextMission(this.worldId, this.save.done) : null;
    this.setNight(story ? !!m?.night : atNight);
    this.physics.tune = setup(this.riderId, this.boardId); this.physics.footing = RIDERS[this.riderId].footing;
    this.physics.tricks.score = 0; this.time = 0;
    this.physics.place(s.x, s.z, s.heading);
    this.physics.reset(); this.physics.events.length = 0;
    this.effects.clear();
    for (const c of this.people) { const show = !c.npc.hidden || (story && (this.save.done.includes('newyork-4') || m?.giver === c.npc.id)); c.person.root.visible = show; c.mover.on = show; }
    this.chase.release(true); this.chase.snap(this.physics, this.skater!.focus.copy(this.physics.pos).setY(this.physics.pos.y + 1.1)); this.chase.startPlay();
    Object.assign(this.save, { world: this.worldId, rider: this.riderId, board: this.boardId, started: this.save.started || story }); writeSave(this.save);
    this.releaseKeys(); this.cutT = 0.2;
    this.setPhase('playing');
    void this.audio.unlock().then(() => this.audio.place(this.worldId, this.isNight));
    this.audio.music(false);
    if (story) {
      const n = MISSIONS.filter((x) => x.world === this.worldId && this.save.done.includes(x.id)).length;
      this.showCard('chapter', this.worldId === 'lagos' ? 'Lagos' : 'New York', m ? (n ? `${n} of 5 done` : this.worldId === 'lagos' ? 'Someone here kept the first tape.' : 'She’s close. Everyone’s being careful not to say so.') : 'Everyone here has told you what they know.');
    }
  }
  toMenu(): void { this.endStorm(); this.director?.abandon(); this.talk = null; this.setPhase('menu'); this.view = 'place'; this.setNight(false); this.setView('title'); this.audio.hush(); this.audio.music(true); }
  pause(on: boolean): void {
    if (on && this.phase === 'playing') { this.releaseKeys(); this.audio.hush(); this.setPhase('paused'); }
    else if (!on && this.phase === 'paused') this.setPhase('playing');
  }
  togglePhoto(): void {
    if (this.storm) return;
    if (this.phase === 'playing') { this.chase.beginOrbit(this.skater!.focus); this.audio.hush(); this.releaseKeys(); this.setPhase('photo'); } else if (this.phase === 'photo') this.setPhase('playing');
  }
  apply(s: Settings): void {
    this.settings = s; this.bind(s.keys);
    this.audio.setVolume(s.volume);
    if (this.chase) { this.chase.sensitivity = s.sensitivity; this.chase.reducedMotion = !s.motion || matchMedia('(prefers-reduced-motion: reduce)').matches; if (this.storm) this.storm.motion = !this.chase.reducedMotion; }
    const level = s.quality === 'low' ? 2 : 0;
    if (this.level !== level && s.quality !== 'auto') { this.level = level; }
    this.lens.focusBlur = s.quality === 'high' || (s.quality === 'auto' && !isTouch);
    this.resize();
  }
  swapFooting(): void { this.physics.footing = this.physics.footing === 'goofy' ? 'regular' : 'goofy'; this.pushHud(true); }
  reset(): void { if (this.storm) return this.stormAgain(); if (this.phase !== 'playing') return; this.physics.reset(); this.effects.clear(); }
  unlockAudio(): void { void this.audio.unlock().then(() => { if (this.phase === 'menu') this.audio.music(true); }); }
  click(): void { this.audio.ui('move'); }

  /* ----------------------------- storm run ----------------------------- */
  /** Builds the storm course and lines everyone up. The city stays loaded underneath. */
  async startStorm(onProgress: (done: number) => void = () => undefined): Promise<void> {
    const mine = ++this.loadId, tune = setup(this.riderId, this.boardId); void this.audio.unlock(); onProgress(0.05);
    const run = await StormRun.create(this.assets, this.cast, this.materials, this.pmrem, this.audio, tune, onProgress);
    if (this.disposed || mine !== this.loadId || !this.world) { run.dispose(); return; }
    this.setNight(false); this.storm = run;
    run.motion = !this.chase.reducedMotion;
    run.onChange = () => this.pushHud(true);
    run.onFinish = (place, time) => { const b = this.save.storm, best = !b.time || time < b.time; this.save.storm = { time: best ? time : b.time, place: b.place ? Math.min(b.place, place) : place }; writeSave(this.save); this.cb.onProgress?.(this.save); return best; };
    this.lens.scene = run.scene; this.smear.enabled = !isTouch; this.helmet.enabled = true; this.finish.enabled = false; this.renderer.shadowMap.enabled = false;
    this.fogFocus = this.lens.focus.toArray() as [number, number, number]; this.lens.focus.set(60, 900, 0.7);
    this.bloom.threshold = 2.2; this.bloom.strength = 0.11; this.renderer.toneMappingExposure = 1.5;
    this.audio.music(false); await this.audio.unlock(); this.audio.gust(true);
    this.releaseKeys(); this.resize();
    // Compile and upload everything behind the loading line, not on the first bend.
    this.renderer.compile(run.scene, run.camera); run.frame(0.001, STILL, true); this.smear.cut(); this.composer.render(0.001);
    onProgress(1); this.setPhase('playing');
  }
  private fogFocus: [number, number, number] = [9, 46, 2.5];
  stormAgain(): void { if (!this.storm) return; this.releaseKeys(); this.storm.again(); this.smear.cut(); this.setPhase('playing'); }
  private endStorm(): void {
    const run = this.storm; if (!run) return;
    this.storm = null; this.lens.scene = this.scene; this.smear.enabled = this.helmet.enabled = false; this.finish.enabled = true; this.renderer.shadowMap.enabled = true; this.lens.focus.set(...this.fogFocus);
    this.bloom.threshold = 2.6; this.bloom.strength = 0.13; this.audio.gust(false); run.dispose(); this.resize();
  }
  get storming(): boolean { return !!this.storm; }
  private stormFrame(dt: number, draw: boolean): void {
    const run = this.storm!, i = this.input; this.readPad();
    run.frame(dt, { left: i.left || i.spinLeft, right: i.right || i.spinRight, tuck: i.push, brake: i.brake, hop: i.jump || i.pressed.has('jump') }, this.phase === 'playing'); i.pressed.clear();
    this.cb.onFast({ balance: 0, combo: 0, heading: 0, goal: null, marks: [], race: run.fast() });
    if (!draw) return;
    const u = this.helmet.uniforms; u.uTime.value = storm.time.value; u.uRush.value = run.motion ? run.rush : 0.15; u.uHit.value = run.hit;
    run.riders.forEach((k, n) => this.smear.riders[n].set(k.sk.root.position.x, k.sk.root.position.y, k.sk.root.position.z, 0));
    this.smear.strength = run.motion ? 1 : 0.25; this.smear.update(this.phase === 'playing' ? dt : 0);
    this.composer.render(dt);
  }

  /* -------------------------------- story ------------------------------ */
  private say(text: string): void { this.note = { id: ++this.uid, text }; this.noteT = 3.2; this.pushHud(true); }
  private showCard(kind: 'start' | 'done' | 'chapter', title: string, text: string): void { this.card = { id: ++this.uid, kind, title, text }; this.cardT = kind === 'chapter' ? 5 : 4; this.pushHud(true); }
  private nearest(): Cast | null {
    let best: Cast | null = null, d = 2.5;
    for (const c of this.people) { if (!c.mover.on) continue; const k = Math.hypot(c.npc.x - this.physics.pos.x, c.npc.z - this.physics.pos.z); if (k < d && Math.abs(c.mover.y - this.physics.pos.y) < 1.2) { d = k; best = c; } }
    return best;
  }
  private get upcoming(): Mission | null { return this.story && !this.director?.mission ? nextMission(this.worldId, this.save.done) : null; }
  interact(): void {
    if (this.phase !== 'playing') return;
    if (this.storm) return;
    const c = this.nearest();
    if (!c || this.physics.mode === 'air' || this.physics.mode === 'grind' || this.physics.mode === 'bail' || this.physics.speed > 3.5) return;
    const m = this.upcoming;
    if (m && m.giver === c.npc.id) {
      if (m.night && !this.isNight) this.setNight(true);
      this.converse(m.brief, c, () => { this.director!.start(m, this.physics); this.showCard('start', m.title, m.steps[0].text); this.audio.ui('start'); });
    } else { const t = c.npc.chat; this.converse([{ who: c.npc.id, text: t[(this.uid = this.uid + 1) % t.length] }], c, () => undefined); }
  }
  private finishMission(m: Mission): void {
    const c = this.people.find((p) => p.npc.id === m.giver) ?? null;
    if (!this.save.done.includes(m.id)) this.save.done.push(m.id);
    if (m.tape && !this.save.tapes.includes(m.tape)) this.save.tapes.push(m.tape);
    this.save.best = Math.max(this.save.best, this.physics.tricks.score); writeSave(this.save);
    this.audio.ui('done');
    // Bring the two together for the last words.
    if (c) { this.physics.place(c.npc.x - Math.sin(c.npc.yaw) * 1.5, c.npc.z - Math.cos(c.npc.yaw) * 1.5, c.npc.yaw + Math.PI, true); this.physics.events.length = 0; }
    this.converse(m.outro, c, () => {
      const more = nextMission(this.worldId, this.save.done);
      this.showCard('done', m.title, m.board ? `New board: ${BOARDS[m.board].name}` : m.tape ?? (more ? 'Someone else is waiting to talk.' : ''));
      const remi = this.people.find((p) => p.npc.hidden);
      if (remi && this.save.done.includes('newyork-4')) { remi.person.root.visible = remi.mover.on = true; }
      this.cb.onProgress?.({ ...this.save, last: m.id });
      if (!more) this.say(this.worldId === 'lagos' ? 'Chapter one is finished. New York is waiting' : 'The film is finished. Thank you for playing');
    });
  }
  private converse(lines: Line[], who: Cast | null, then: () => void): void {
    const p = this.physics;
    if (p.mode === 'ground') { p.vel.multiplyScalar(0.2); this.input.pressed.add('walk'); p.step(this.input); }
    this.releaseKeys();
    p.held = true;
    if (who) {
      const a = Math.atan2(-(who.npc.x - p.pos.x), -(who.npc.z - p.pos.z)); p.fwd.set(-Math.sin(a), 0, -Math.cos(a));
      who.person.yaw = a + Math.PI;
    }
    this.talk = { lines, i: 0, who, then, age: 0 };
    this.setPhase('talk');
    this.line();
  }
  private line(): void {
    const t = this.talk!, l = t.lines[t.i], w = t.who, mine = l.who === 'you';
    t.age = 0;
    if (this.skater) this.skater.talking = mine;
    for (const c of this.people) { const on = c.npc.id === l.who; c.person.talking = on; if (on) c.person.puppet.play(c.npc.talk, 0.35); else if (w === c) c.person.puppet.play(c.npc.idle === 'phone' ? 'breathe' : c.npc.idle, 0.45); }
    // Over the shoulder of whoever is listening, on alternating sides.
    if (w) {
      const you = this.tmp.copy(this.physics.pos), them = w.person.root.position, dx = them.x - you.x, dz = them.z - you.z, d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d, rx = -fz, rz = fx;
      const wide = t.i === 0 && t.lines.length > 2, subj = mine ? you : them, s = mine ? -1 : 1, back = wide ? 1.7 : 0.95, off = wide ? 1.15 : 0.62;
      const from = new Vector3((mine ? them.x : you.x) - fx * s * back + rx * off, subj.y + (wide ? 1.62 : 1.6), (mine ? them.z : you.z) - fz * s * back + rz * off);
      const at = new Vector3(subj.x - rx * (wide ? 0.05 : 0.17), subj.y + (wide ? 1.3 : 1.5), subj.z - rz * (wide ? 0.05 : 0.17));
      this.chase.frame(from, at, wide ? 42 : 34);
    }
    this.pushHud(true);
  }
  /** Next line of dialogue. */
  advance(): void {
    const t = this.talk;
    if (!t || t.age < 0.25) return;
    this.audio.ui('move');
    if (t.i + 1 < t.lines.length) { t.i++; return this.line(); }
    this.talk = null; this.physics.held = false;
    if (this.skater) this.skater.talking = false;
    for (const c of this.people) { c.person.talking = false; c.person.puppet.play(c.npc.idle, 0.6); }
    this.chase.release();
    this.setPhase('playing');
    t.then();
  }
  skipTalk(): void { if (this.talk) { this.talk.i = this.talk.lines.length - 1; this.talk.age = 1; this.advance(); } }

  /** What the map screen draws. */
  mapData() {
    const L = this.world!.layout, m = this.upcoming, p = this.physics;
    return {
      bounds: L.bounds, solids: L.solids.filter((s) => s.bottom < 2), rails: L.rails.map((r) => r.points.map((q) => [q.x, q.z] as const)),
      you: { x: p.pos.x, z: p.pos.z, a: Math.atan2(-p.fwd.x * p.travel, -p.fwd.z * p.travel) },
      goals: this.director?.marks() ?? [],
      people: this.people.filter((c) => c.mover.on).map((c) => ({ x: c.npc.x, z: c.npc.z, name: c.npc.name, next: m?.giver === c.npc.id })),
    };
  }

  /* ------------------------------- input ------------------------------ */
  private bind(k: Keys): void { this.bound = new Map((Object.entries(k) as [Action, string][]).map(([a, c]) => [c, a])); this.releaseKeys(); }
  /** The touch stick. Each axis -1..1, down is positive. */
  stick(x: number, y: number): void {
    const i = this.input, was = [i.push, i.brake]; this.audio.wake();
    if (this.phase !== 'playing') x = y = 0;
    i.left = x < -0.3; i.right = x > 0.3; i.spinLeft = x < -0.45; i.spinRight = x > 0.45; i.push = y < -0.5; i.brake = y > 0.55; i.run = Math.hypot(x, y) > 0.92;
    if (i.push && !was[0]) i.pressed.add('push');
    if (i.brake && !was[1]) i.pressed.add('brake');
  }
  touchJump(on: boolean): void { this.input.jump = on && this.phase === 'playing'; if (this.input.jump) this.input.pressed.add('jump'); }
  press(a: PressAction): void { if (this.phase === 'playing') this.input.pressed.add(a); }
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Focused buttons keep their native Space and Enter.
    if ((e.code === 'Space' || e.code === 'Enter') && e.target instanceof HTMLButtonElement) return;
    if (this.phase === 'talk') {
      if (!e.repeat && (['Space', 'Enter'].includes(e.code) || ['talk', 'jump'].includes(this.bound.get(plain(e.code)) ?? ''))) { e.preventDefault(); this.advance(); }
      return;
    }
    if (this.phase === 'photo') {
      if (this.bound.get(plain(e.code)) === 'photo' || e.code === 'Escape') { if (!e.repeat) this.togglePhoto(); }
      else if (e.code === 'ArrowLeft') this.chase.drag(-28, 0);
      else if (e.code === 'ArrowRight') this.chase.drag(28, 0);
      else if (e.code === 'ArrowUp') this.chase.drag(0, 24);
      else if (e.code === 'ArrowDown') this.chase.drag(0, -24);
      if (e.code.startsWith('Arrow')) e.preventDefault();
      return;
    }
    if (this.phase !== 'playing') return;
    const a = this.bound.get(plain(e.code));
    if (!a) return;
    e.preventDefault();
    if (HOLD.has(a)) this.input[a as Held] = true;
    if (e.repeat) return;
    if (a === 'photo') this.togglePhoto(); else if (a === 'talk') this.interact(); else if (a === 'reset') this.reset();
    else if (PRESS.has(a)) this.input.pressed.add(a as PressAction);
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const a = this.bound.get(plain(e.code));
    if (a && HOLD.has(a)) this.input[a as Held] = false;
  };
  private readonly releaseKeys = (): void => {
    const i = this.input;
    i.push = i.brake = i.left = i.right = i.spinLeft = i.spinRight = i.jump = i.run = false;
    i.pressed.clear();
  };
  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'photo' && this.phase !== 'playing' && this.phase !== 'menu') return;
    this.audio.wake();
    // A second finger zooms in Photo Mode, and otherwise waits its turn.
    if (this.dragging >= 0) { if (this.phase === 'photo') { this.pinch = e.pointerId; this.pinchAt.set(e.clientX, e.clientY); } return; }
    this.dragging = e.pointerId;
    this.pointer.set(e.clientX, e.clientY);
    this.host.setPointerCapture(e.pointerId);
  };
  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.pinch >= 0 && (e.pointerId === this.pinch || e.pointerId === this.dragging)) {
      const before = this.pinchAt.distanceTo(this.pointer); (e.pointerId === this.pinch ? this.pinchAt : this.pointer).set(e.clientX, e.clientY);
      const after = this.pinchAt.distanceTo(this.pointer); if (before > 8 && after > 8 && this.phase === 'photo') this.chase.zoom(Math.log(before / after) / 0.0011);
      return;
    }
    if (this.dragging !== e.pointerId) return;
    const dx = e.clientX - this.pointer.x, dy = e.clientY - this.pointer.y;
    this.pointer.set(e.clientX, e.clientY);
    if (this.phase === 'photo') this.chase.drag(dx, dy);
    else if (this.phase === 'playing' && !this.storm) this.chase.look_(dx, dy, this.physics.mode === 'walk');
    else if (this.view === 'rider' || this.view === 'board') this.spin -= dx * 0.007;
  };
  private readonly onPointerUp = (e: PointerEvent): void => { if (e.pointerId === this.pinch) this.pinch = -1; if (this.dragging === e.pointerId) this.dragging = this.pinch = -1; };
  private pinch = -1; private readonly pinchAt = new Vector2();
  private readonly onLost = (e: Event): void => { e.preventDefault(); this.stop(); this.audio.hush(); this.cb.onLost?.(); };
  private readonly onWheel = (e: WheelEvent): void => {
    if (this.phase !== 'photo') return;
    e.preventDefault();
    this.chase.zoom(e.deltaY);
  };
  private readonly onVisibility = (): void => {
    // On a phone, a call or a lock screen should not cost you the race.
    if (document.hidden) { if (isTouch) this.pause(true); this.stop(); this.releaseKeys(); this.audio.hush(); } else if (this.world) { this.audio.wake(); this.start(); }
  };
  private padDown = 0;
  /** Standard gamepads: left stick to steer or walk, A to pop, X/B to flip. */
  private readPad(): void {
    const g = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (!g || this.phase !== 'playing') return;
    const i = this.input, x = g.axes[0], y = g.axes[1], b = (n: number) => g.buttons[n]?.pressed ?? false;
    let now = 0; const bits: [number, PressAction | 'talk' | 'reset'][] = [[0, 'jump'], [2, 'kickflip'], [1, 'heelflip'], [3, 'walk'], [5, 'shuvit'], [4, 'fsShuvit'], [12, 'talk'], [9, 'reset']];
    for (const [n, a] of bits) if (b(n)) { now |= 1 << n; if (!(this.padDown & (1 << n))) { if (a === 'talk') this.interact(); else if (a === 'reset') this.reset(); else i.pressed.add(a); } }
    i.left = x < -0.35; i.right = x > 0.35; i.push = y < -0.45 || g.buttons[7]?.value > 0.3; i.brake = y > 0.45; i.jump = b(0); i.run = b(10) || b(6);
    if (i.push && !(this.padDown & (1 << 20))) i.pressed.add('push');
    if (i.push) now |= 1 << 20;
    i.spinLeft = x < -0.5; i.spinRight = x > 0.5;
    if (!this.storm && Math.hypot(g.axes[2], g.axes[3]) > 0.15) this.chase.look_(g.axes[2] * 11, g.axes[3] * 8, this.physics.mode === 'walk');
    this.padDown = now;
  }

  /* -------------------------------- loop ------------------------------ */
  private start(): void {
    if (this.raf || this.disposed) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const real = (now - this.last) / 1000;
      this.last = now;
      if (!this.world || !this.skater) return;
      this.frame(Math.min(MAX_DT, Math.max(0, real)));
      this.watchQuality(real);
    };
    this.raf = requestAnimationFrame(loop);
  }
  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Advance everything by `dt` seconds and draw. */
  frame(dt: number, draw = true): void {
    if (this.storm) return this.stormFrame(dt, draw);
    const p = this.physics, sk = this.skater!, cam = this.chase.camera;
    const live = this.phase === 'playing' || this.phase === 'talk' || this.phase === 'menu';
    if (this.phase === 'photo') this.chase.update(dt, 'photo', p, sk.focus);
    else if (live) {
      clock.value += dt;
      let sim = dt;
      if (this.phase === 'playing') {
        this.readPad();
        if (this.freeze > 0) { const f = Math.min(this.freeze, sim); this.freeze -= f; sim -= f; }
        this.time += dt; p.viewYaw = this.chase.yaw;
        this.acc += sim;
        while (this.acc >= STEP) {
          this.acc -= STEP;
          p.step(this.input);
          this.handleEvents();
          // Stop at the impact: the rest of this frame belongs to the hit-stop.
          if (this.freeze > 0) { this.acc = 0; break; }
        }
        this.director!.update(sim, p);
      } else if (this.phase === 'menu') { this.viewT += dt; if (this.view === 'title' || this.view === 'place') this.menuShot(4); else this.menuShot(6); }
      else if (this.talk) this.talk.age += dt;
      // Carry the leftover time into the drawn position, so any refresh rate is smooth.
      this.offset.copy(p.vel).multiplyScalar(this.freeze > 0 || this.phase !== 'playing' ? 0 : this.acc);
      if (this.phase === 'talk') p.walkSpeed = 0;
      p.pos.add(this.offset);
      sk.update(sim, p);
      this.effects.update(sim, p, sk.focus);
      this.chase.update(dt, this.phase, p, sk.focus);
      p.pos.sub(this.offset);
      this.life!.update(dt, p.pos, p.mode === 'walk' ? 0 : p.speed, cam.position);
      this.updatePeople(dt);
      if (this.isNight) { cam.getWorldDirection(this.tmp); this.meteors.update(dt, cam.position, Math.atan2(this.tmp.z, this.tmp.x)); }
      if (this.phase === 'playing') { this.audio.update(p); this.footsteps(dt); }
    }
    this.placeSun();
    this.sky.position.copy(cam.position);
    // Move the rider's light towards what the bake recorded where he is.
    this.world!.grid.sample(p.pos.x, p.pos.z, this.here);
    const cut = (this.cutT -= dt) > 0, k = cut ? 1 : 1 - Math.exp(-dt * 14), a0 = this.here.ambient / this.world!.open, amb = this.worldId === 'plaza' ? a0 : a0 * (1 + 1.25 * Math.exp(-this.here.ambient * 2.4)) + 0.04 + 0.34 * Math.exp(-this.here.ambient * 2.4), lamp = (this.here.lamps + 0.16) * night.value;
    skaterLight.uSunHere.value += (this.here.sun - skaterLight.uSunHere.value) * k;
    skaterLight.uAmbHere.value += (amb - skaterLight.uAmbHere.value) * k;
    skaterLight.uLampHere.value += (lamp - skaterLight.uLampHere.value) * k;
    const key = this.phase === 'talk' ? (this.isNight ? 1.5 : Math.max(0, 0.9 - this.here.sun)) : 0;
    keyLight.value += (key - keyLight.value) * (this.phase === 'talk' ? k * 0.4 : 1);
    // Eyes adjust: a little brighter under the bridge, a little darker in full sun.
    const bright = this.isNight ? lamp * 0.45 + 0.12 : amb * 0.75 + this.here.sun * 0.75, goal = this.isNight ? 1.5 * Math.min(1.5, Math.max(0.78, Math.pow(0.5 / bright, 0.22))) : 0.66 * (this.worldId === 'plaza' ? 1 : Math.min(1.95, Math.max(1.02, Math.pow(1.35 / (bright + 0.05), 0.4))));
    this.exposure += (goal - this.exposure) * (cut ? 1 : 1 - Math.exp(-dt * 1.6)); this.renderer.toneMappingExposure = this.exposure;
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) this.note = null;
    if (this.cardT > 0 && (this.cardT -= dt) <= 0) this.card = null;
    this.fast();
    this.hudClock += dt;
    if (this.hudClock >= HUD_INTERVAL) this.pushHud(false);
    if (draw) {
      this.effects.setViewport(this.composer.renderTarget1.height, cam.fov);
      this.finish.uniforms.uTime.value = (this.finish.uniforms.uTime.value + 0.137) % 7;
      this.composer.render(dt);
    }
  }

  private updatePeople(dt: number): void {
    const p = this.physics, eye = this.chase.camera.position;
    this.head.copy(p.pos).setY(p.pos.y + 1.55);
    for (const c of this.people) {
      if (!c.person.root.visible) continue;
      const d = Math.hypot(c.npc.x - p.pos.x, c.npc.z - p.pos.z), seen = Math.hypot(c.npc.x - eye.x, c.npc.z - eye.z), talking = this.talk?.who === c;
      if (!talking) { const want = d < 4.2 ? Math.atan2(-(p.pos.x - c.npc.x), -(p.pos.z - c.npc.z)) : c.npc.yaw; c.person.yaw += Math.atan2(Math.sin(want - c.person.yaw), Math.cos(want - c.person.yaw)) * Math.min(1, dt * 2.4); }
      c.person.gazeAt = d < 7 ? this.head : null;
      this.life!.lit(c.person.light, c.npc.x, c.npc.z, Math.min(1, dt * 8));
      if (seen < 70) c.person.update(dt);
    }
  }
  private footsteps(dt: number): void {
    const p = this.physics;
    if (p.mode !== 'walk' || p.walkSpeed < 0.3) { this.stepT = 0.2; return; }
    this.stepT -= dt * (p.walkSpeed > 2 ? p.walkSpeed / 0.93 : p.walkSpeed / 0.66);
    if (this.stepT <= 0) { this.stepT += 1; this.audio.footstep(p.walkSpeed); }
  }

  private fast(): void {
    const p = this.physics, h = this.chase.yaw, cam = this.chase.camera, marks: { a: number; kind: 'goal' | 'person' | 'mission' }[] = [];
    let goal = null as import('./types').FastHud['goal'];
    if (this.phase === 'playing') {
      const m = this.upcoming, giver = m ? this.people.find((c) => c.npc.id === m.giver) : null, rel = (x: number, z: number) => { const a = Math.atan2(-(x - p.pos.x), -(z - p.pos.z)) - h; return -Math.atan2(Math.sin(a), Math.cos(a)); };
      const t = this.director!.target(p) ?? (giver && giver.mover.on ? { x: giver.npc.x, z: giver.npc.z, y: giver.mover.y + 0.9 } : null);
      for (const c of this.people) if (c.mover.on && c !== giver) marks.push({ a: rel(c.npc.x, c.npc.z), kind: 'person' });
      if (t) {
        marks.push({ a: rel(t.x, t.z), kind: giver && !this.director!.mission ? 'mission' : 'goal' });
        const metres = Math.hypot(t.x - p.pos.x, t.z - p.pos.z), v = this.tmp.set(t.x, t.y + 1.35, t.z).project(cam), off = v.z > 1 || Math.abs(v.x) > 0.94 || Math.abs(v.y) > 0.9;
        goal = { x: (v.x * 0.5 + 0.5) * 100, y: (0.5 - v.y * 0.5) * 100, off, metres };
      }
    }
    this.cb.onFast({ balance: p.balance, combo: p.tricks.comboLeft, heading: h, goal, marks });
  }

  private handleEvents(): void {
    const p = this.physics, sk = this.skater!;
    for (const e of p.events) {
      this.director!.event(e, p);
      switch (e.type) {
        case 'push': this.audio.push(); break;
        case 'pop':
          this.audio.pop(e.charge);
          this.effects.dust(p.pos, 3, 0.35);
          break;
        case 'catch': this.audio.catchBoard(e.clean); break;
        case 'kerb': this.audio.bump(1.6); this.chase.shake(0.08); break;
        case 'mount': this.audio.catchBoard(false); break;
        case 'land': {
          this.audio.land(e.impact);
          sk.impact(e.impact);
          if (e.impact > 2.6) {
            const k = Math.min(1, (e.impact - 2.6) / 5);
            this.freeze = 0.02 + 0.015 * k;
            this.chase.shake(0.16 + 0.5 * k);
            this.effects.dust(p.pos, 5 + Math.round(13 * k), 0.7 + k);
          }
          break;
        }
        case 'grindStart':
          this.audio.lock(e.rail !== 'ledge');
          sk.impact(2.4);
          this.freeze = 0.022;
          this.chase.shake(0.24);
          this.effects.spark(this.tmp.copy(p.pos).setY(p.pos.y + 0.02), p.vel, 22, 1.2);
          break;
        case 'bump': this.audio.bump(e.speed); this.chase.shake(0.12); break;
        case 'bail':
          this.audio.bail(e.speed);
          this.freeze = 0.035;
          this.chase.shake(0.55);
          this.effects.dust(p.pos, 16, 1.1);
          break;
        case 'respawn': this.chase.snap(p, sk.focus.copy(p.pos).setY(p.pos.y + 1.1)); break;
        default: break;
      }
    }
    p.events.length = 0;
  }

  /** The live shadow map follows the rider and only holds things that move. */
  private placeSun(): void {
    const s = this.sun, p = this.physics;
    this.tmp.copy(p.pos).setY(p.pos.y + 0.75);
    if (p.mode === 'bail') this.tmp.lerp(p.boardPos, 0.4);
    s.target.position.copy(this.tmp);
    s.position.copy(this.tmp).addScaledVector(SUN_DIRECTION, 18);
    s.target.updateMatrixWorld();
  }

  private setPhase(p: Phase): void { this.phase = p; this.pushHud(true); }
  private pushHud(force: boolean): void {
    this.hudClock = 0;
    const p = this.physics as SkatePhysics | undefined;
    if (!p) return;
    const t = p.tricks, near = !this.storm && this.phase === 'playing' && p.speed < 3.6 ? this.nearest() : null, m = this.upcoming, l = this.talk ? this.talk.lines[this.talk.i] : null;
    const name = l ? (l.who === 'you' ? RIDERS[this.riderId].name : NPCS.find((n) => n.id === l.who)?.name ?? '') : '';
    const next: HudState = {
      phase: this.phase, score: t.score, time: Math.floor(this.time), onFoot: p.mode === 'walk', night: this.isNight,
      stance: p.stance === 'natural' ? p.footing : p.stance,
      trickId: t.trickId, trick: t.label, points: t.points, multiplier: t.multiplier, comboState: t.comboState, clean: t.clean,
      balancing: p.balancing && this.phase === 'playing',
      prompt: near ? `Talk to ${near.npc.name}` : '',
      objective: this.director?.objective() ?? (m && this.phase === 'playing' ? { title: PLACES[this.worldId].name, text: `Find ${NPCS.find((n) => n.id === m.giver)!.name}`, progress: '', time: -1 } : null),
      talk: l ? { name, text: l.text, mine: l.who === 'you', step: this.talk!.i, last: this.talk!.i === this.talk!.lines.length - 1 } : null,
      note: this.note, card: this.storm ? null : this.card,
      race: this.storm?.hud(RIDERS[this.riderId].name, this.save.storm.time) ?? null,
    };
    const old = this.hud;
    if (!force && old && (Object.keys(next) as (keyof HudState)[]).every((k) => (k === 'objective' || k === 'talk' || k === 'race' ? JSON.stringify(old[k]) === JSON.stringify(next[k]) : old[k] === next[k]))) return;
    this.hud = next;
    this.cb.onHud(next);
  }

  /** Step detail down if frames run long for a couple of seconds. */
  private watchQuality(real: number): void {
    if (this.options.quality === 'high' || this.settings.quality !== 'auto' || this.level >= 3 || real > 0.4) return;
    this.slow = real > 0.023 ? this.slow + real : Math.max(0, this.slow - real * 2);
    if (this.slow < 2.2) return;
    this.slow = 0;
    this.level++;
    if (this.level === 2) {
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.lens.focusBlur = false;
    }
    if (this.level === 3) { this.bloom.enabled = false; this.lens.occlusion = false; }
    this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    const ratio = Math.min(devicePixelRatio || 1, (isTouch ? [2, 1.7, 1.4, 1] : [1.75, 1.25, 1, 0.75])[this.level]);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    for (const f of [this.finish, this.helmet]) (f.uniforms.uSize.value as Vector2).set(w * ratio, h * ratio);
    this.storm?.resize(w / h, h * ratio);
    (this.chase as ChaseCamera | undefined)?.resize(w / h);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.stop();
    this.ro.disconnect();
    removeEventListener('keydown', this.onKeyDown);
    removeEventListener('keyup', this.onKeyUp);
    removeEventListener('blur', this.releaseKeys);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.host.removeEventListener('pointerdown', this.onPointerDown);
    this.host.removeEventListener('pointermove', this.onPointerMove);
    this.host.removeEventListener('pointerup', this.onPointerUp);
    this.host.removeEventListener('pointercancel', this.onPointerUp);
    this.host.removeEventListener('wheel', this.onWheel);
    this.endStorm();
    this.audio.dispose();
    this.leave();
    this.meteors.dispose();
    disposeTree(this.scene);
    this.materials.dispose();
    this.cast.dispose();
    this.props.dispose();
    this.assets.dispose();
    this.pmrem.dispose();
    this.sun.dispose();
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    m.geometry?.dispose();
    const mats: Material[] = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const x of mats) x.dispose();
  });
}
