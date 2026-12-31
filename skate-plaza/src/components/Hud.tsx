'use client';

import { memo, useEffect, useRef, type RefObject } from 'react';
import { keyName, type Keys } from '@/game/keys';
import type { FastHud, HudState } from '@/game/types';
import { Line } from './Line';

export interface HudActions { photo(): void; footing(): void; advance(): void; skip(): void; interact(): void }
/** The engine writes here every frame; React is not involved. */
export type FastSink = RefObject<((v: FastHud) => void) | null>;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** A mouse click must not leave Space bound to the button just clicked. */
const release = (e: React.MouseEvent<HTMLButtonElement>) => { if (e.detail > 0) e.currentTarget.blur(); };
const DIRS = ['N', '', 'NW', '', 'W', '', 'SW', '', 'S', '', 'SE', '', 'E', '', 'NE', ''];
const SPAN = 1.15; // radians from the centre of the compass to its edge

export const Hud = memo(function Hud({ state, fast, keys, touch, actions }: { state: HudState; fast: FastSink; keys: Keys; touch: boolean; actions: HudActions }) {
  const bar = useRef<HTMLDivElement>(null), tick = useRef<HTMLDivElement>(null), ticks = useRef<HTMLDivElement>(null), marks = useRef<HTMLDivElement>(null), goal = useRef<HTMLDivElement>(null), metres = useRef<HTMLSpanElement>(null);
  const { phase, comboState } = state, K = (a: keyof Keys) => <b>{keyName(keys[a])}</b>;

  useEffect(() => {
    fast.current = (v) => {
      if (bar.current) bar.current.style.transform = `scaleX(${v.combo.toFixed(3)})`;
      if (tick.current) {
        // Same quadratic as the drawn arc, so the tick rides exactly on the line.
        const b = Math.max(-1, Math.min(1, v.balance)), t = 0.5 + b * 0.5, x = 12 + 176 * t, y = 48 - 100 * t * (1 - t);
        tick.current.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(b * 28).toFixed(1)}deg)`;
        tick.current.dataset.edge = Math.abs(b) > 0.68 ? 'true' : 'false';
      }
      const place = (el: HTMLElement, a: number) => { const k = a / SPAN; el.style.left = `${50 + k * 50}%`; el.style.opacity = String(Math.max(0, Math.min(1, (1 - Math.abs(k)) * 4))); };
      if (ticks.current) [...ticks.current.children].forEach((c, i) => { const a = (i / 16) * Math.PI * 2 - v.heading; place(c as HTMLElement, -Math.atan2(Math.sin(a), Math.cos(a))); });
      if (marks.current) [...marks.current.children].forEach((c, i) => { const m = v.marks[i], el = c as HTMLElement; if (!m) { el.style.opacity = '0'; return; } place(el, Math.max(-SPAN * 0.96, Math.min(SPAN * 0.96, m.a))); el.style.opacity = m.kind === 'person' && Math.abs(m.a) > SPAN ? '0' : '1'; el.dataset.kind = m.kind; });
      if (goal.current) { const g = v.goal; goal.current.style.opacity = g && !g.off && g.metres > 3 ? '1' : '0'; if (g) { goal.current.style.left = `${g.x}%`; goal.current.style.top = `${g.y}%`; if (metres.current) metres.current.textContent = `${Math.round(g.metres)} m`; } }
    };
    return () => { fast.current = null; };
  }, [fast]);

  if (phase === 'photo') {
    return <div className="hud"><div className="corner bottom-right"><p className="keys"><b>Drag</b> orbit <b>{touch ? 'Pinch' : 'Scroll'}</b> zoom</p><button type="button" className="text-button" onClick={(e) => { release(e); actions.photo(); }}>{touch ? null : K('photo')} Back to skating</button></div></div>;
  }
  if (phase === 'talk' && state.talk) {
    const t = state.talk;
    return (
      <div className="hud talking">
        <div className="bars-film" aria-hidden="true" />
        <button type="button" className="speech" onClick={(e) => { release(e); actions.advance(); }} aria-label="Next line">
          <span className="who" data-mine={t.mine}>{t.name}</span>
          <span className="said" key={t.step} aria-live="polite">{t.text}</span>
        </button>
        <div className="corner bottom-right">{touch ? null : <p className="keys"><b>Space</b> next</p>}<button type="button" className="text-button" onClick={(e) => { release(e); actions.skip(); }}>Skip</button></div>
      </div>
    );
  }

  return (
    <div className="hud" data-night={state.night}>
      <div className="compass" aria-hidden="true">
        <div ref={ticks} className="compass-ticks">{DIRS.map((d, i) => <span key={i} data-big={i % 4 === 0}>{d}</span>)}</div>
        <div ref={marks} className="compass-marks">{Array.from({ length: 8 }, (_, i) => <i key={i} />)}</div>
      </div>

      {state.objective ? (
        <div className="corner top-left objective" key={state.objective.title + state.objective.text}>
          <p className="objective-title">{state.objective.title}</p>
          <p className="objective-text">{state.objective.text}</p>
          {state.objective.progress || state.objective.time >= 0 ? <p className="objective-count">{state.objective.progress ? <span>{state.objective.progress}</span> : null}{state.objective.time >= 0 ? <b data-low={state.objective.time <= 10}>{clock(state.objective.time)}</b> : null}</p> : null}
        </div>
      ) : null}

      <div className="corner top-right">
        <p className="stat">Score <b>{state.score.toLocaleString('en')}</b></p>
        <p className="stat">Time <b>{clock(state.time)}</b></p>
        <button type="button" className="text-button stance" title="Swap between goofy and regular" aria-label={`Stance: ${state.stance}. Swap footing`} onClick={(e) => { release(e); actions.footing(); }}>Stance <b>{state.onFoot ? 'on foot' : state.stance}</b></button>
      </div>

      <div ref={goal} className="goal" aria-hidden="true"><i /><span ref={metres} /></div>

      <div className="corner bottom-left trick" data-state={comboState}>
        {/* Keyed by trick, so each addition replays the pop. */}
        <div key={state.trickId} className="trick-pop"><p className="trick-name">{state.trick}</p></div>
        <p className="trick-points">{state.points.toLocaleString('en')} <span>× {state.multiplier.toFixed(1)}</span>{state.clean ? <em>Clean catch</em> : null}</p>
        <div className="combo"><div ref={bar} /></div>
      </div>

      <div className="centre">
        {state.note ? <p className="note" key={state.note.id} role="status">{state.note.text}</p> : null}
        {state.prompt ? <button type="button" className="prompt" onClick={(e) => { release(e); actions.interact(); }}>{touch ? null : K('talk')}{state.prompt}</button> : null}
        <div className="balance" data-on={state.balancing} aria-hidden="true">
          <svg viewBox="0 0 200 60" width="200" height="60"><path d="M12 48 Q100 -2 188 48" fill="none" stroke="currentColor" strokeWidth="2.4" /><path d="M7 41 L16 54 M193 41 L184 54" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
          <div ref={tick} className="tick"><span /></div>
        </div>
      </div>

      {state.card ? (
        <div className="card" key={state.card.id} data-kind={state.card.kind} role="status">
          <h2>{state.card.title}</h2><Line progress={state.card.kind === 'done' ? 1 : 0.62} /><p>{state.card.text}</p>
        </div>
      ) : null}

      {touch ? null : <div className="corner bottom-right">
        <p className="keys">{state.onFoot ? <>{K('push')} walk {K('run')} run {K('walk')} skate</> : <>{K('push')} push {K('jump')} ollie {K('kickflip')} {K('heelflip')} flip {K('walk')} walk</>}</p>
        <p className="keys">{K('map')} map {K('photo')} photo <b>Esc</b> pause</p>
      </div>}
    </div>
  );
});
