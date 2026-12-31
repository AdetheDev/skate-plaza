'use client';

import { useEffect, useState } from 'react';
import { ACTIONS, allowed, DEFAULT_KEYS, keyName, rebind, type Action, type Keys } from '@/game/keys';

/** Click a key, press the one you want instead. */
export function KeyEditor({ keys, race = false, onChange }: { keys: Keys; race?: boolean; onChange(k: Keys): void }) {
  const [wait, setWait] = useState<Action | null>(null), [said, setSaid] = useState('');
  useEffect(() => {
    if (!wait) return;
    // First in line, so the press doesn't also play the game or move around the menu.
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') { setWait(null); setSaid(''); return; }
      if (!allowed(e.code)) { setSaid(`${e.key || 'That key'} can’t be used. Try another.`); return; }
      const next = rebind(keys, wait, e.code), moved = ACTIONS.find(([a]) => a !== wait && next[a] !== keys[a]);
      setSaid(moved ? `${moved[2]} is now ${keyName(next[moved[0]])}` : '');
      onChange(next); setWait(null);
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [wait, keys, onChange]);

  const changed = ACTIONS.some(([a, d]) => keys[a] !== d);
  return (
    <div className="keys-edit">
      <p className="keys-help" role="status">{wait ? said || 'Press the key you want. Esc cancels.' : said || 'Choose a key to change it. Esc always pauses.'}</p>
      <ul>
        {ACTIONS.filter((a) => !race || a[3]).map(([a, , skate, storm]) => {
          const label = race ? storm : skate;
          return <li key={a}><span>{label}</span><button type="button" className="keycap" data-wait={wait === a} aria-label={`${label}: ${keyName(keys[a])}. Change`} onBlur={() => setWait((w) => (w === a ? null : w))} onClick={() => { setSaid(''); setWait(a); }}>{wait === a ? 'Press a key' : keyName(keys[a])}</button></li>;
        })}
      </ul>
      {changed ? <button type="button" className="quiet" onClick={() => { setSaid(''); onChange({ ...DEFAULT_KEYS }); }}>Put the original keys back</button> : null}
    </div>
  );
}
