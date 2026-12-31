'use client';

import { useMemo, useState } from 'react';
import type { SkateEngine, Settings } from '@/game/engine';
import { plain } from '@/game/keys';
import type { HudState } from '@/game/types';
import { KeyEditor } from './Keys';
import { MISSIONS } from '@/game/story';
import { Line } from './Line';
import { CityMap } from './Map';
import { useList } from './Menu';
import { SettingsPanel } from './Settings';
import { TOUCH_KEYS, TOUCH_STORM } from './TouchControls';

export function Pause({ engine, state, settings, tab: first, touch, onEditTouch, onSettings, onResume, onQuit }: { engine: SkateEngine; state: HudState; settings: Settings; tab: 'map' | 'controls' | 'settings'; touch: boolean; onEditTouch(): void; onSettings(s: Settings): void; onResume(): void; onQuit(): void }) {
  const [tab, setTab] = useState(first);
  const nav = useList(onResume);
  const race = !!state.race;
  const map = useMemo(() => engine.mapData(), [engine]);
  return (
    <div className="pause" ref={nav.ref} onKeyDown={(e) => { if (plain(e.code) === settings.keys.map && !e.repeat && !race) { e.preventDefault(); if (tab === 'map') onResume(); else setTab('map'); return; } nav.onKeyDown(e); }}>
      <div className="pause-side">
        <h2>Paused</h2>
        <Line progress={0.16 + (engine.save.done.length / MISSIONS.length) * 0.84} />
        {race ? <p className="about"><b>Storm run</b><br />Place {state.race!.place} of {state.race!.of}</p> : null}
        {state.objective && !race ? <p className="about"><b>{state.objective.title}</b><br />{state.objective.text}</p> : null}
        <nav aria-label="Pause menu">
          <button type="button" data-first onClick={onResume}>Resume</button>
          {race ? <button type="button" onClick={() => engine.stormAgain()}>Start the race again</button> : null}
          {race ? null : <button type="button" aria-pressed={tab === 'map'} onClick={() => setTab('map')}>Map</button>}
          <button type="button" aria-pressed={tab === 'controls'} onClick={() => setTab('controls')}>Controls</button>
          <button type="button" aria-pressed={tab === 'settings'} onClick={() => setTab('settings')}>Settings</button>
          <button type="button" onClick={onQuit}>Leave for the main menu</button>
        </nav>
      </div>
      <div className="pause-main">
        {tab === 'map' ? <CityMap data={map} /> : null}
        {tab === 'controls' ? (touch
          ? <div className="touch-help"><button type="button" className="next" onClick={onEditTouch}>Move or resize the buttons</button><dl className="key-list">{(race ? TOUCH_STORM : TOUCH_KEYS).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
          : <KeyEditor keys={settings.keys} race={race} onChange={(keys) => onSettings({ ...settings, keys })} />) : null}
        {tab === 'settings' ? <SettingsPanel value={settings} onChange={onSettings} /> : null}
      </div>
    </div>
  );
}
