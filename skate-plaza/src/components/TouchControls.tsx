'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { DEFAULT_PADS, type PadId, type PadLayout } from '@/game/keys';
import type { PressAction } from '@/game/types';

export interface TouchActions {
  /** Each axis -1..1; down is positive. */
  stick(x: number, y: number): void;
  jump(on: boolean): void;
  press(a: PressAction): void;
  pause(): void;
  photo(): void;
}

export const TOUCH_KEYS: readonly (readonly [string, string])[] = [
  ['Stick up', 'Push, or walk forward'], ['Stick left, right', 'Carve, balance a grind, spin in the air'], ['Stick down', 'Brake. While carving, powerslide'], ['Hold Ollie', 'Crouch. Let go to ollie'],
  ['In the air', 'Tap a flip or a shuvit'], ['Stick up or down in the air', 'Land in a nose manual or manual'], ['Step off', 'Walk. Tap Skate to get back on'], ['Drag the right side', 'Look around'], ['Photo', 'Drag to orbit, pinch to zoom'],
];
export const TOUCH_STORM: readonly (readonly [string, string])[] = [['Stick left, right', 'Steer. The road is wet, so turn early'], ['Stick up', 'Tuck, for speed on the straights'], ['Stick down', 'Brake'], ['Hop', 'Clear a works barrier or a meteor'], ['Glowing ring', 'A meteor is about to land there. Go round it']];

/** True on phones and tablets, and on anything else once it is touched. A letter key hands control back to the keyboard. */
export function useTouch(): boolean {
  const [touch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches);
  useEffect(() => {
    const down = (e: globalThis.PointerEvent) => { if (e.pointerType === 'touch') setTouch(true); };
    const key = (e: KeyboardEvent) => { if (e.isTrusted && /^Key[WASD]$/.test(e.code)) setTouch(false); };
    addEventListener('pointerdown', down, true); addEventListener('keydown', key);
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', key); };
  }, []);
  return touch;
}

/** The base appears wherever the thumb lands, so nobody has to look for it. */
function Stick({ move }: { move(x: number, y: number): void }) {
  const base = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null), id = useRef(-1), at = useRef([0, 0]);
  const go = (e: PointerEvent) => {
    const R = 52, dx = e.clientX - at.current[0], dy = e.clientY - at.current[1], k = Math.min(1, R / (Math.hypot(dx, dy) || 1));
    if (knob.current) knob.current.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    move((dx * k) / R, (dy * k) / R);
  };
  const end = (e: PointerEvent) => {
    if (id.current !== e.pointerId) return;
    id.current = -1; move(0, 0);
    if (knob.current) knob.current.style.transform = '';
    if (base.current) { base.current.style.left = base.current.style.top = ''; base.current.dataset.on = 'false'; }
  };
  return (
    <div className="stick-zone" aria-hidden="true" onPointerMove={(e) => { if (id.current === e.pointerId) go(e); }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onPointerDown={(e) => {
        if (id.current >= 0) return;
        const r = e.currentTarget.getBoundingClientRect();
        id.current = e.pointerId; at.current = [e.clientX, e.clientY]; e.currentTarget.setPointerCapture(e.pointerId);
        if (base.current) { base.current.style.left = `${e.clientX - r.left}px`; base.current.style.top = `${e.clientY - r.top}px`; base.current.dataset.on = 'true'; }
      }}>
      <div className="stick" ref={base}><div ref={knob} /></div>
    </div>
  );
}

const isTall = () => innerHeight > innerWidth;
function useTall(): boolean {
  const [tall, setTall] = useState(isTall);
  useEffect(() => { const f = () => setTall(isTall()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return tall;
}
/** Where the player put a button. Swapping sides mirrors it. */
const spot = (l: PadLayout, tall: boolean, id: PadId): CSSProperties | undefined => { const v = (tall ? l.tall : l.wide)[id]; return v && { translate: `${l.flip ? -v[0] : v[0]}px ${v[1]}px` }; };

/** Acts the moment a finger lands. A click waits for it to lift. */
function Pad({ className, style, children, down, up }: { className: PadId; style?: CSSProperties; children: ReactNode; down(): void; up?(): void }) {
  const id = useRef(-1);
  const end = (e: PointerEvent) => { if (id.current !== e.pointerId) return; id.current = -1; up?.(); };
  return (
    <button type="button" tabIndex={-1} className={`pad ${className}`} style={style} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onPointerDown={(e) => { e.preventDefault(); if (id.current >= 0) return; id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); down(); }}>
      {children}
    </button>
  );
}

const FACES: readonly (readonly [PadId, string])[] = [['main', 'Ollie'], ['p1', 'Kick flip'], ['p2', 'Heel flip'], ['p3', 'Shuvit'], ['p4', 'Front shuvit'], ['off', 'Step off']];

/** Drag any button where you want it. Kept separately for upright and sideways. */
export function TouchEditor({ layout, onChange, onDone }: { layout: PadLayout; onChange(l: PadLayout): void; onDone(): void }) {
  const tall = useTall(), drag = useRef<{ id: PadId; p: number; x: number; y: number; from: [number, number]; box: DOMRect } | null>(null);
  const side = tall ? 'tall' : 'wide', sign = layout.flip ? -1 : 1;
  const move = (e: PointerEvent) => {
    const d = drag.current; if (!d || d.p !== e.pointerId) return;
    // Stay on the screen, and clear of the pause button's row.
    const dx = Math.max(4 - d.box.left, Math.min(innerWidth - 4 - d.box.right, e.clientX - d.x)), dy = Math.max(64 - d.box.top, Math.min(innerHeight - 4 - d.box.bottom, e.clientY - d.y));
    onChange({ ...layout, [side]: { ...layout[side], [d.id]: [Math.round(d.from[0] + dx * sign), Math.round(d.from[1] + dy)] } });
  };
  const end = (e: PointerEvent) => { if (drag.current?.p === e.pointerId) drag.current = null; };
  return (
    <div className="touch-edit" role="dialog" aria-modal="true" aria-label="Touch buttons">
      <div className="edit-bar">
        <p>Drag the buttons where you want them.</p>
        <label>Size<input type="range" min={0.7} max={1.4} step={0.05} value={layout.size} onChange={(e) => onChange({ ...layout, size: Number(e.target.value) })} /></label>
        <div><button type="button" className="quiet" aria-pressed={layout.flip} onClick={() => onChange({ ...layout, flip: !layout.flip })}>Swap sides</button><button type="button" className="quiet" onClick={() => onChange({ ...DEFAULT_PADS })}>Reset</button><button type="button" className="next" onClick={onDone}>Done</button></div>
      </div>
      <div className="touch" data-flip={layout.flip} style={{ '--pad': layout.size } as CSSProperties}>
        <div className="stick-zone" aria-hidden="true"><div className="stick"><div /></div></div>
        <div className="pads">
          {FACES.map(([id, name]) => <button key={id} type="button" className={`pad ${id}`} style={spot(layout, tall, id)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
            onPointerDown={(e) => { if (drag.current) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id, p: e.pointerId, x: e.clientX, y: e.clientY, from: layout[side][id] ?? [0, 0], box: e.currentTarget.getBoundingClientRect() }; }}>{name}</button>)}
        </div>
      </div>
    </div>
  );
}

export function TouchControls({ storm, onFoot, layout, actions }: { storm: boolean; onFoot: boolean; layout: PadLayout; actions: TouchActions }) {
  const tall = useTall(), at = (id: PadId) => ({ className: id, style: spot(layout, tall, id) });
  // Nothing may stay held once the controls go away.
  useEffect(() => () => { actions.stick(0, 0); actions.jump(false); }, [actions]);
  return (
    <div className="touch" data-storm={storm} data-flip={layout.flip} style={{ '--pad': layout.size } as CSSProperties}>
      <Stick move={actions.stick} />
      <div className="touch-top">
        <button type="button" className="tool" aria-label="Pause" onClick={actions.pause}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5v14M16 5v14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg></button>
        {storm ? null : <button type="button" className="tool" aria-label="Photo mode" onClick={actions.photo}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.4" /></svg></button>}
      </div>
      <div className="pads">
        {storm ? <Pad key="hop" {...at('main')} down={() => actions.jump(true)} up={() => actions.jump(false)}>Hop</Pad>
          : onFoot ? <Pad key="skate" {...at('main')} down={() => actions.press('walk')}>Skate</Pad>
            : <>
              <Pad key="ollie" {...at('main')} down={() => actions.jump(true)} up={() => actions.jump(false)}>Ollie</Pad>
              <Pad {...at('p1')} down={() => actions.press('kickflip')}>Kick flip</Pad>
              <Pad {...at('p2')} down={() => actions.press('heelflip')}>Heel flip</Pad>
              <Pad {...at('p3')} down={() => actions.press('shuvit')}>Shuvit</Pad>
              <Pad {...at('p4')} down={() => actions.press('fsShuvit')}>Front shuvit</Pad>
              <Pad {...at('off')} down={() => actions.press('walk')}>Step off</Pad>
            </>}
      </div>
    </div>
  );
}
