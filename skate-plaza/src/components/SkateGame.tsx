'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emptySave, writeSave, type Save } from '@/game/director';
import { SkateEngine, type Settings } from '@/game/engine';
import { plain, readKeys, readPads } from '@/game/keys';
import type { BoardId, RiderId, WorldId } from '@/game/roster';
import type { FastHud, HudState } from '@/game/types';
import { Hud, type HudActions } from './Hud';
import { Line } from './Line';
import { Menu, type MenuActions } from './Menu';
import { Pause } from './Pause';
import { DEFAULTS } from './Settings';
import { StormHud } from './StormHud';
import { TouchControls, TouchEditor, useTouch, type TouchActions } from './TouchControls';

const webgl = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } };
const PROBLEMS = {
  webgl: 'The game couldn’t start because WebGL is off in this browser. Turn on hardware acceleration, then reload.',
  files: 'The game couldn’t load all of its files. Check your connection, then reload.',
  lost: 'This device ran out of graphics memory. Close other tabs and apps, then reload.',
};
const PREFS = 'unfinished-line-settings';
const readPrefs = (): Settings => { try { const s = JSON.parse(localStorage.getItem(PREFS) ?? '{}'); return { ...DEFAULTS, ...s, keys: readKeys(s?.keys), pads: readPads(s?.pads) }; } catch { return DEFAULTS; } };

/** On a phone, use the whole screen, sideways. iPhones don't allow it, and that's fine. */
const goWide = () => {
  if (!matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return;
  const lock = () => (screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> }).lock?.('landscape');
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(lock).catch(() => undefined);
};

export default function SkateGame({ assetBase = '/assets/' }: { assetBase?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<SkateEngine | null>(null);
  const fast = useRef<((v: FastHud) => void) | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [failed, setFailed] = useState<keyof typeof PROBLEMS | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState<number | null>(0);
  const [heading, setHeading] = useState('');
  const [save, setSave] = useState<Save>(emptySave);
  const [place, setPlace] = useState<WorldId>('lagos');
  const [rider, setRider] = useState<RiderId>('dayo');
  const [board, setBoard] = useState<BoardId>('marker');
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [tab, setTab] = useState<'map' | 'controls' | 'settings'>('map');
  const touch = useTouch(), [editing, setEditing] = useState(false);
  const phase = hud?.phase;

  const fail = useCallback((e: unknown) => { console.error(e); setFailed(webgl() ? 'files' : 'webgl'); }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let live = true;
    (async () => {
      const e = await SkateEngine.create(el, { onHud: (h) => { if (live) setHud(h); }, onFast: (v) => fast.current?.(v), onProgress: () => { if (live && engine.current) setSave({ ...engine.current.save }); }, onLost: () => { if (live) setFailed('lost'); } }, { assetBase, quality: location.hash === '#high' ? 'high' : 'auto' }, () => live);
      if (!e) return;
      engine.current = e;
      if (process.env.NODE_ENV !== 'production' || location.hash === '#debug') (window as unknown as { __skate?: SkateEngine | null }).__skate = e;
      const s = e.save, prefs = readPrefs(), w = (s.world in { lagos: 1, newyork: 1, plaza: 1 } ? s.world : 'lagos') as WorldId;
      setSave({ ...s }); setPlace(w); setRider(s.rider as RiderId); setBoard(s.board as BoardId); setSettings(prefs);
      e.setBoard(s.board as BoardId);
      await e.setRider(s.rider as RiderId);
      await e.enter(w, (d) => { if (live) setLoading((n) => Math.max(n ?? 0, d)); });
      if (!live) return;
      e.apply(prefs);
      setLoading(null); setReady(true);
    })().catch((e) => { if (live) fail(e); });
    return () => {
      live = false;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [assetBase, fail]);

  const enter = useCallback(async (id: WorldId) => {
    const e = engine.current;
    if (!e) return;
    setPlace(id);
    if (e.worldId === id) return;
    setLoading(0);
    try { await e.enter(id, (d) => setLoading((n) => Math.max(n ?? 0, d))); e.setView('place'); } catch (x) { return fail(x); }
    setLoading(null);
  }, [fail]);

  const menu = useMemo<MenuActions>(() => ({
    place: (id) => void enter(id),
    rider: (id) => { setRider(id); void engine.current?.setRider(id).catch(fail); },
    board: (id) => { setBoard(id); engine.current?.setBoard(id); },
    view: (v) => engine.current?.setView(v),
    start: (story, dark) => { goWide(); engine.current?.play(story, dark); },
    storm: async () => {
      const e = engine.current; if (!e) return;
      goWide(); setHeading('Storm run'); setLoading(0);
      try { await e.startStorm((d) => setLoading((n) => Math.max(n ?? 0, d))); } catch (x) { fail(x); }
      setLoading(null); setHeading('');
    },
    fresh: () => { const e = engine.current; if (!e) return; e.save = { ...emptySave(), rider: e.save.rider, board: 'marker' }; writeSave(e.save); setSave({ ...e.save }); setBoard('marker'); e.setBoard('marker'); },
    settings: (s) => { setSettings(s); engine.current?.apply(s); try { localStorage.setItem(PREFS, JSON.stringify(s)); } catch { /* private window */ } },
    touch: () => engine.current?.unlockAudio(),
    move: () => engine.current?.click(),
  }), [enter, fail]);
  const actions = useMemo<HudActions>(() => ({
    photo: () => engine.current?.togglePhoto(), footing: () => engine.current?.swapFooting(),
    advance: () => engine.current?.advance(), skip: () => engine.current?.skipTalk(), interact: () => engine.current?.interact(),
  }), []);
  const fingers = useMemo<TouchActions>(() => ({
    stick: (x, y) => engine.current?.stick(x, y), jump: (on) => engine.current?.touchJump(on), press: (a) => engine.current?.press(a), photo: () => engine.current?.togglePhoto(),
    pause: () => { setTab(engine.current?.storming ? 'controls' : 'map'); engine.current?.pause(true); },
  }), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || phase !== 'playing') return;
      const map = plain(e.code) === settings.keys.map, help = e.key === '?' && !Object.values(settings.keys).includes(e.code);
      if (e.code === 'Escape' || map || help) { e.preventDefault(); setTab(help || engine.current?.storming ? 'controls' : 'map'); engine.current?.pause(true); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [phase, settings.keys]);

  const quit = () => { engine.current?.toMenu(); if (engine.current) setSave({ ...engine.current.save }); };
  return (
    <main className="game" data-ready={ready} data-phase={phase ?? 'loading'} data-touch={touch}>
      <h1 className="sr-only">Unfinished Line</h1>
      <div ref={host} className="stage" data-veil={ready && loading !== null} />
      {touch && ready && !failed && phase === 'playing' && !hud?.race?.result ? <TouchControls storm={!!hud?.race} onFoot={!!hud?.onFoot} layout={settings.pads} actions={fingers} /> : null}
      {failed ? <p className="notice">{PROBLEMS[failed]}</p>
        : !ready ? <div className="boot" role="status"><p>Unfinished Line</p><Line progress={loading ?? 1} /><span>Loading, {Math.round((loading ?? 1) * 100)}%</span></div>
          : phase === 'menu' || phase === 'loading' ? <Menu heading={heading} save={save} loading={loading} place={place} rider={rider} board={board} settings={settings} touch={touch} onEditTouch={() => setEditing(true)} actions={menu} />
            : phase === 'paused' && hud && engine.current ? <Pause engine={engine.current} state={hud} settings={settings} tab={tab} touch={touch} onEditTouch={() => setEditing(true)} onSettings={menu.settings} onResume={() => engine.current?.pause(false)} onQuit={quit} />
              : hud?.race ? <StormHud state={hud} race={hud.race} fast={fast} keys={settings.keys} touch={touch} onAgain={() => engine.current?.stormAgain()} onLeave={quit} />
                : hud ? <Hud state={hud} fast={fast} keys={settings.keys} touch={touch} actions={actions} /> : null}
      {editing ? <TouchEditor layout={settings.pads} onChange={(pads) => menu.settings({ ...settings, pads })} onDone={() => setEditing(false)} /> : null}
    </main>
  );
}
