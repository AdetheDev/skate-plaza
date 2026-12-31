'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';
import { keyName, type Keys } from '@/game/keys';
import type { HudState, RaceHud } from '@/game/types';
import type { FastSink } from './Hud';
import { useList } from './Menu';

const PLACES = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
export const lap = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const two = (n: number) => String(n).padStart(2, '0');

/** What the helmet camera burns into its picture, plus the few numbers a racer needs. */
export function StormHud({ state, race, fast, keys, touch, onAgain, onLeave }: { state: HudState; race: RaceHud; fast: FastSink; keys: Keys; touch: boolean; onAgain(): void; onLeave(): void }) {
  const speed = useRef<HTMLElement>(null), time = useRef<HTMLElement>(null), fov = useRef<HTMLSpanElement>(null), stamp = useRef<HTMLSpanElement>(null), pack = useRef<HTMLDivElement>(null), level = useRef<HTMLDivElement>(null), shelter = useRef<HTMLParagraphElement>(null), threat = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let last = '';
    fast.current = (v) => {
      const r = v.race; if (!r) return;
      if (speed.current) speed.current.textContent = String(Math.round(r.speed));
      if (time.current) time.current.textContent = lap(r.time);
      if (fov.current) fov.current.textContent = `${r.fov}°`;
      if (shelter.current) shelter.current.style.opacity = r.draft > 0.25 ? '1' : '0';
      if (threat.current) { const on = r.threat > 0; threat.current.style.opacity = on ? '1' : '0'; if (on) threat.current.textContent = `Meteor, ${Math.max(5, Math.round(r.threat / 5) * 5)} m`; }
      if (pack.current) [...pack.current.children].forEach((c, i) => { (c as HTMLElement).style.left = `${(r.pack[i] * 100).toFixed(2)}%`; });
      const d = new Date(), now = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
      if (stamp.current && now !== last) stamp.current.textContent = last = now;
      // The microphone mostly hears wind.
      if (level.current) level.current.style.transform = `scaleX(${Math.min(1, 0.1 + r.speed / 190 + Math.random() * 0.14).toFixed(2)})`;
    };
    return () => { fast.current = null; };
  }, [fast]);

  const done = race.result;
  return (
    <div className="hud storm" data-phase={state.phase}>
      <div className="corner top-left cam"><p><i className="rec" aria-hidden="true" />Helmet camera</p><p>{race.name}, number 10</p></div>
      <div className="corner top-right cam"><p><span ref={stamp} /><svg viewBox="0 0 26 12" width="26" height="12" aria-hidden="true"><path d="M.75.75h21v10.5h-21zM23.5 4v4" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M3 3h11v6H3z" fill="currentColor" /></svg></p><p>View <span ref={fov} /></p></div>
      <div className="pack" ref={pack} aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} data-me={i === 9} />)}</div>

      <div className="corner bottom-left standing"><p className="place" key={race.place}><b>{race.place}</b> of {race.of}</p><p className="cam" ref={shelter}>Slipstream</p></div>
      <div className="corner bottom-right standing"><p><b ref={speed}>0</b> km/h</p><p className="cam"><span ref={time as never} />{race.best ? ` best ${lap(race.best)}` : ''}</p><div className="level" aria-hidden="true"><div ref={level} /></div></div>

      <p className="threat" ref={threat} />
      {race.count >= 0 && !done ? <p className="count" key={race.count} role="status">{race.count || 'Go'}</p> : null}
      {race.count > 0 && !done ? <p className="how">{touch ? <><b>Stick</b> steer <b>Up</b> tuck <b>Down</b> brake</> : <><b>{keyName(keys.left)} {keyName(keys.right)}</b> steer <b>{keyName(keys.push)}</b> tuck <b>{keyName(keys.brake)}</b> brake <b>{keyName(keys.jump)}</b> hop</>}</p> : null}
      {done ? <Result r={done} best={race.best} onAgain={onAgain} onLeave={onLeave} /> : null}
    </div>
  );
}

function Result({ r, best, onAgain, onLeave }: { r: NonNullable<RaceHud['result']>; best: number; onAgain(): void; onLeave(): void }) {
  const nav = useList(onLeave);
  return (
    <div className="result" ref={nav.ref} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); } nav.onKeyDown(e as KeyboardEvent<HTMLDivElement>); }}>
      <h2>{PLACES[r.place]}</h2>
      <p>{lap(r.time)}{r.best ? ', your best run' : `, best ${lap(best)}`}</p>
      <div className="result-row"><button type="button" className="next" data-first onClick={onAgain}>Race again</button><button type="button" className="quiet" onClick={onLeave}>Leave for the main menu</button></div>
    </div>
  );
}
