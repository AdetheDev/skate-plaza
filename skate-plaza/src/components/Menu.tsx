'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BOARD_ORDER, BOARDS, PLACES, RIDER_ORDER, RIDERS, type BoardId, type RiderId, type Stats, type WorldId } from '@/game/roster';
import type { Save } from '@/game/director';
import type { Settings } from '@/game/engine';
import { MISSIONS } from '@/game/story';
import { KeyEditor } from './Keys';
import { Line } from './Line';
import { SettingsPanel } from './Settings';
import { lap } from './StormHud';

export interface MenuActions {
  place(id: WorldId): void;
  rider(id: RiderId): void;
  board(id: BoardId): void;
  view(v: 'title' | 'rider' | 'board' | 'place'): void;
  start(story: boolean, night: boolean): void;
  storm(): void;
  fresh(): void;
  settings(s: Settings): void;
  touch(): void;
  move(): void;
}
type Screen = 'title' | 'place' | 'rider' | 'board' | 'settings' | 'keys' | 'credits';
const PLACE_ORDER: WorldId[] = ['lagos', 'newyork', 'plaza'];
const STAT_NAMES: [keyof Stats, string][] = [['pop', 'Pop'], ['speed', 'Speed'], ['turn', 'Turning'], ['balance', 'Balance'], ['flip', 'Flip']];

/** Up and down move between choices; Enter is the button's own. */
export function useList(onBack?: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape' && onBack) { e.preventDefault(); e.stopPropagation(); onBack(); return; }
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!d || (e.target as HTMLElement).matches('input, select')) return;
    const all = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select') ?? [])], i = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[(i + d + all.length) % all.length]?.focus();
  }, [onBack]);
  useEffect(() => { (ref.current?.querySelector<HTMLElement>('[data-first]') ?? ref.current?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true }); }, []);
  return { ref, onKeyDown };
}

function Panel({ title, back, children, foot }: { title: string; back?: () => void; children: ReactNode; foot?: ReactNode }) {
  const nav = useList(back);
  return (
    <div className="panel" ref={nav.ref} onKeyDown={nav.onKeyDown}>
      <h2>{title}</h2>
      {children}
      <div className="panel-foot">{foot}{back ? <button type="button" className="quiet" onClick={back}>Back</button> : null}</div>
    </div>
  );
}
function Bars({ stats }: { stats: Stats }) {
  return <dl className="bars">{STAT_NAMES.map(([k, n]) => <div key={k}><dt>{n}</dt><dd aria-label={`${stats[k]} of 5`}><i style={{ transform: `scaleX(${stats[k] / 5})` }} /></dd></div>)}</dl>;
}

export function Menu({ heading, save, loading, place, rider, board, settings, touch, onEditTouch, actions }: { heading: string; touch: boolean; onEditTouch(): void; save: Save; loading: number | null; place: WorldId; rider: RiderId; board: BoardId; settings: Settings; actions: MenuActions }) {
  const [screen, setScreen] = useState<Screen>('title');
  const [story, setStory] = useState(true);
  const [dark, setDark] = useState(false);
  const go = (s: Screen) => { actions.touch(); actions.move(); setScreen(s); actions.view(s === 'rider' || s === 'board' ? s : s === 'place' ? 'place' : 'title'); };
  const done = save.done.length, busy = loading !== null;
  const owned = (b: BoardId) => !BOARDS[b].from || save.done.includes(BOARDS[b].from!);
  const chapter = (w: WorldId) => { const all = MISSIONS.filter((m) => m.world === w); return `${all.filter((m) => save.done.includes(m.id)).length} of ${all.length} done`; };

  return (
    <div className="menu" data-screen={screen} data-busy={busy}>
      {screen === 'title' ? (
        <Title save={save} done={done} busy={busy} touch={touch}
          onContinue={() => { actions.touch(); actions.start(true, false); }}
          onStory={() => { setStory(true); if (save.started) actions.fresh(); go('place'); }}
          onFree={() => { setStory(false); go('place'); }} onStorm={() => { actions.touch(); actions.move(); actions.storm(); }} go={go} />
      ) : null}
      {screen === 'place' ? (
        <Panel title={story ? 'Where does it start?' : 'Where to?'} back={() => go('title')} foot={<button type="button" className="next" disabled={busy} onClick={() => go('rider')}>Choose a rider</button>}>
          <ul className="choices">
            {PLACE_ORDER.filter((p) => !story || p !== 'plaza').map((p) => (
              <li key={p}>
                <button type="button" data-first={p === place || undefined} aria-pressed={p === place} disabled={busy && p !== place} onClick={() => { actions.move(); actions.place(p); if (p === 'plaza') setDark(false); }}>
                  <b>{PLACES[p].name}</b><span>{story ? `${p === 'lagos' ? 'Chapter one' : 'Chapter two'}, ${chapter(p)}` : PLACES[p].district}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="about">{PLACES[place].about}</p>
          {!story && place !== 'plaza' ? (
            <div className="switch" role="group" aria-label="Time of day">
              <button type="button" aria-pressed={!dark} onClick={() => setDark(false)}>Golden hour</button>
              <button type="button" aria-pressed={dark} onClick={() => setDark(true)}>Meteor night</button>
            </div>
          ) : null}
        </Panel>
      ) : null}
      {screen === 'rider' ? (
        <Panel title="Who’s skating?" back={() => go('place')} foot={<button type="button" className="next" disabled={busy} onClick={() => go('board')}>Choose a board</button>}>
          <ul className="choices">
            {RIDER_ORDER.map((r) => (
              <li key={r}><button type="button" data-first={r === rider || undefined} aria-pressed={r === rider} onFocus={() => { if (r !== rider) actions.rider(r); }} onClick={() => { actions.move(); actions.rider(r); }}><b>{RIDERS[r].name}</b><span>{RIDERS[r].from}, {RIDERS[r].footing}</span></button></li>
            ))}
          </ul>
          <p className="about">{RIDERS[rider].about}</p>
          <Bars stats={RIDERS[rider].stats} />
        </Panel>
      ) : null}
      {screen === 'board' ? (
        <Panel title="And on what?" back={() => go('rider')} foot={<button type="button" className="next" disabled={busy || !owned(board)} onClick={() => actions.start(story, dark)}>{story ? 'Start the story' : 'Skate'}</button>}>
          <ul className="choices">
            {BOARD_ORDER.map((b) => (
              <li key={b}><button type="button" data-first={b === board || undefined} aria-pressed={b === board} aria-disabled={!owned(b)} onFocus={() => { if (b !== board && owned(b)) actions.board(b); }} onClick={() => { actions.move(); if (owned(b)) actions.board(b); }}><b>{BOARDS[b].name}</b><span>{owned(b) ? '' : `Finish ${BOARDS[b].from!.startsWith('lagos') ? 'chapter one' : 'chapter two'} to earn it`}</span></button></li>
            ))}
          </ul>
          <p className="about">{BOARDS[board].about}</p>
          <Bars stats={BOARDS[board].stats} />
        </Panel>
      ) : null}
      {screen === 'settings' ? <Panel title="Settings" back={() => go('title')}><SettingsPanel value={settings} onChange={actions.settings} controls={touch ? { label: 'Move or resize the touch buttons', open: onEditTouch } : { label: 'Change the keys', open: () => go('keys') }} /></Panel> : null}
      {screen === 'keys' ? <Panel title="Keys" back={() => go('settings')}><KeyEditor keys={settings.keys} onChange={(keys) => actions.settings({ ...settings, keys })} /></Panel> : null}
      {screen === 'credits' ? (
        <Panel title="Credits" back={() => go('title')}>
          <div className="credits">
            <p>Story, code, levels, signs, music and sound were made for this game. The people, places and shops in it are invented.</p>
            <p>Characters and recorded motion: Microsoft Rocketbox (MIT). Trees: EZ-Tree by Daniel Greenheck (MIT). Surface scans and street objects: Poly Haven and ambientCG (CC0). Two car bodies: Mint free 3D models (CC0). Type: Marcellus, Barlow and B612 Mono (OFL). Storm run was inspired by a three.js piece by Jav (@javpixel_art). Built with three.js, React and Next.js.</p>
          </div>
        </Panel>
      ) : null}
      {busy ? <div className="loading" role="status"><Line progress={loading!} /><p>Loading {heading || PLACES[place].name}</p></div> : null}
    </div>
  );
}

function Title({ save, done, busy, touch, onContinue, onStory, onFree, onStorm, go }: { save: Save; done: number; busy: boolean; touch: boolean; onContinue(): void; onStory(): void; onFree(): void; onStorm(): void; go(s: Screen): void }) {
  const nav = useList(), [sure, setSure] = useState(false), more = save.started && done < MISSIONS.length;
  return (
    <div className="title" ref={nav.ref} onKeyDown={nav.onKeyDown}>
      <p className="wordmark" aria-hidden="true">Unfinished Line</p>
      <Line progress={0.16 + (done / MISSIONS.length) * 0.84} className="title-line" />
      <nav aria-label="Main menu">
        {more ? <button type="button" data-first disabled={busy} onClick={onContinue}>Continue</button> : null}
        {sure ? <button type="button" data-first onClick={onStory}>Erase progress and start again</button> : <button type="button" data-first={!more || undefined} disabled={busy} onClick={() => (save.started ? setSure(true) : onStory())}>New story</button>}
        <button type="button" disabled={busy} onClick={onFree}>Free skate</button>
        <button type="button" disabled={busy} onClick={onStorm}>Storm run{save.storm.time ? <small>best {lap(save.storm.time)}</small> : <small>downhill, under falling meteors</small>}</button>
        <button type="button" onClick={() => go('settings')}>Settings</button>
        <button type="button" onClick={() => go('credits')}>Credits</button>
      </nav>
      <p className="needs">{touch ? 'Turn your phone sideways for the best view.' : 'You’ll need a keyboard or a gamepad. You can change the keys in Settings.'}</p>
    </div>
  );
}
