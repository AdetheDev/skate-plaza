import type { Tune } from './physics';
import type { ClipName, PersonId } from './people';
import type { Footing } from './types';

export type RiderId = 'dayo' | 'ines' | 'marcus' | 'teo';
export type BoardId = 'marker' | 'lagoon' | 'crosstown' | 'tapehead' | 'plank';
export type WorldId = 'lagos' | 'newyork' | 'plaza';

/** 0..5 bars shown on the selection screens; `tune` is what the physics uses. */
export interface Stats { pop: number; speed: number; turn: number; balance: number; flip: number }
const tune = (s: Stats): Tune => ({ pop: 0.88 + s.pop * 0.048, speed: 0.86 + s.speed * 0.056, turn: 0.8 + s.turn * 0.08, balance: 0.7 + s.balance * 0.12, flip: 0.84 + s.flip * 0.064 });

export const RIDERS: Record<RiderId, { name: string; from: string; about: string; person: PersonId; footing: Footing; gait: ClipName; rest: ClipName; stats: Stats }> = {
  dayo: { name: 'Dayo', from: 'Lagos', about: 'Learned on the bridge ramps with a borrowed board. Quick feet, high pop.', person: 'dayo', footing: 'regular', gait: 'walkCool', rest: 'idle', stats: { pop: 4, speed: 3, turn: 3, balance: 2, flip: 3 } },
  ines: { name: 'Inês', from: 'Porto', about: 'Skates ledges for hours without falling. Nothing rattles her.', person: 'ines', footing: 'regular', gait: 'walkF', rest: 'idleF', stats: { pop: 2, speed: 2, turn: 4, balance: 5, flip: 2 } },
  marcus: { name: 'Marcus', from: 'New York', about: 'Pushes harder than anyone and hits spots at full speed.', person: 'marcus', footing: 'goofy', gait: 'walkCool', rest: 'idle', stats: { pop: 3, speed: 5, turn: 2, balance: 2, flip: 3 } },
  teo: { name: 'Teo', from: 'Barcelona', about: 'Flips the board like it’s on a string. Everything else is style.', person: 'teo', footing: 'goofy', gait: 'walk', rest: 'breathe', stats: { pop: 3, speed: 2, turn: 3, balance: 2, flip: 5 } },
};
export const RIDER_ORDER: readonly RiderId[] = ['dayo', 'ines', 'marcus', 'teo'];

export const BOARDS: Record<BoardId, { name: string; about: string; stats: Stats; /** Mission that hands it over. */ from?: string }> = {
  marker: { name: 'Marker', about: 'The all-rounder. No surprises.', stats: { pop: 3, speed: 3, turn: 3, balance: 3, flip: 3 } },
  crosstown: { name: 'Crosstown', about: 'Big soft wheels. Holds speed over cracks and brick.', stats: { pop: 2, speed: 5, turn: 2, balance: 4, flip: 1 } },
  tapehead: { name: 'Tapehead', about: 'Narrow and light. Flips early, forgives little.', stats: { pop: 4, speed: 2, turn: 3, balance: 1, flip: 5 } },
  lagoon: { name: 'Lagoon', about: 'Painted by Femi. Snaps harder than anything on the rack.', stats: { pop: 5, speed: 3, turn: 3, balance: 3, flip: 3 }, from: 'lagos-5' },
  plank: { name: 'Remi’s plank', about: 'Her old deck: chipped, slow and impossible to fall off.', stats: { pop: 3, speed: 3, turn: 4, balance: 5, flip: 4 }, from: 'newyork-5' },
};
export const BOARD_ORDER: readonly BoardId[] = ['marker', 'crosstown', 'tapehead', 'lagoon', 'plank'];

export function setup(r: RiderId, b: BoardId): Tune {
  const a = RIDERS[r].stats, c = BOARDS[b].stats, mix = (k: keyof Stats) => a[k] * 0.5 + c[k] * 0.5;
  return tune({ pop: mix('pop'), speed: mix('speed'), turn: mix('turn'), balance: mix('balance'), flip: mix('flip') });
}

export const PLACES: Record<WorldId, { name: string; district: string; about: string }> = {
  lagos: { name: 'Lagos', district: 'Under the flyover', about: 'A market road, a square by the lagoon, and ramps poured by hand beneath the bridge.' },
  newyork: { name: 'New York', district: 'Lower East Side', about: 'Courthouse steps, a schoolyard, and a park in the shadow of the bridge.' },
  plaza: { name: 'Practice plaza', district: 'Free skate only', about: 'Five stairs, a handrail, two hubbas and quarter pipes. A quiet place to learn.' },
};
