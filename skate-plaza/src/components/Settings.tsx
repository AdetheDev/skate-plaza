'use client';

import type { Settings } from '@/game/engine';
import { DEFAULT_KEYS, DEFAULT_PADS } from '@/game/keys';

export const DEFAULTS: Settings = { volume: 0.8, sensitivity: 1, quality: 'auto', subtitles: true, motion: true, keys: DEFAULT_KEYS, pads: DEFAULT_PADS };
export function SettingsPanel({ value, controls, onChange }: { value: Settings; /** Opens the key list, or the touch button editor. */ controls?: { label: string; open(): void }; onChange(s: Settings): void }) {
  const set = (p: Partial<Settings>) => onChange({ ...value, ...p });
  return (
    <div className="settings">
      <label>Sound<input type="range" min={0} max={1} step={0.05} value={value.volume} onChange={(e) => set({ volume: Number(e.target.value) })} /></label>
      <label>Look speed<input type="range" min={0.4} max={2} step={0.1} value={value.sensitivity} onChange={(e) => set({ sensitivity: Number(e.target.value) })} /></label>
      <label>Picture<select value={value.quality} onChange={(e) => set({ quality: e.target.value as Settings['quality'] })}><option value="auto">Adjust automatically</option><option value="high">Best looking</option><option value="low">Smoothest</option></select></label>
      <label className="check"><input type="checkbox" checked={value.motion} onChange={(e) => set({ motion: e.target.checked })} />Camera shake and sway</label>
      {controls ? <button type="button" className="quiet change" onClick={controls.open}>{controls.label}</button> : null}
    </div>
  );
}
