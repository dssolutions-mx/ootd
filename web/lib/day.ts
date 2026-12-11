// A day of moments (gym, office, dinner) in words and states. Pure, so `node --test` can load it too.
import type { Category, MomentOverride, Weather } from '@ootd/types.ts';
import { article } from './format.ts';
import { capitalize } from './piece.ts';

/** One moment as the Today page shows it; built on the server from a MomentPlan, safe for client components. */
export interface MomentView {
  occasion: string;
  active: boolean;
  evening: boolean;
  /** The previous moment this one keeps pieces from (office → dinner), or null. */
  carryFrom: string | null;
  suggestions: { ids: number[]; why: string[]; carried: number[] }[];
  slots: Record<Category, number[]>;
  dirty: number;
  worn: { id: number; liked: boolean; ids: number[] } | null;
  /** The occasion's usual range, before today's tweak. */
  baseFormality: { min: number; max: number };
  /** What this moment is dressed for right now (override applied). */
  formality: { min: number; max: number };
  override: MomentOverride;
  /** Forecast before the override. Null when there is no forecast. */
  forecastTemp: number | null;
  forecastRain: number | null;
}

export type MomentState = 'logged' | 'next' | 'later';

// shortcut: mirrors the private PLACES in src/core/compose.ts; export placeOf from the core to keep one list.
const PLACES: Record<string, string> = {
  office: 'the office',
  casual: 'a casual day',
  relaxed: 'a relaxed day',
  gym: 'the gym',
  dinner: 'dinner',
  formal: 'a formal event',
  date: 'a date',
  party: 'a party',
  run: 'a run',
  training: 'training',
  travel: 'travel',
  outdoor: 'the outdoors',
};

/** "the office", "dinner"; an occasion it doesn't know reads as its own name. */
export const placeOf = (occasion: string) => (Object.hasOwn(PLACES, occasion) ? PLACES[occasion]! : occasion);

/** "The gym, then the office, then dinner." A one-moment day reads as before: "An office day." */
export function daySentence(occasions: string[]): string {
  if (occasions.length === 1) {
    const [o] = occasions as [string];
    return /^an? /.test(placeOf(o)) ? `${capitalize(placeOf(o))}.` : `${article(o)} ${o} day.`;
  }
  return `${capitalize(occasions.map(placeOf).join(', then '))}.`;
}

/** Logged when worn; the first one not logged is next; the rest come later. */
export function momentStates(moments: { worn: unknown }[]): MomentState[] {
  const next = moments.findIndex((m) => !m.worn);
  return moments.map((m, n) => (m.worn ? 'logged' : n === next ? 'next' : 'later'));
}

/** The day's moments plus any logged today that aren't among them (a CLI wear, a one-moment view), so no outfit goes missing. */
export function withLogged(moments: string[], loggedNewestFirst: { occasion: string }[]): string[] {
  return [...new Set([...moments, ...loggedNewestFirst.toReversed().map((o) => o.occasion)])];
}

/** What evening moments are dressed for: the mean of the day's low and high (as the core's warmthFor). */
export const eveningTemp = (w: Weather) => Math.round((w.temp_min_c + w.temp_max_c) / 2);

/** The learned comfort offset in words; positive runs cold. */
export function comfortSentence(offsetC: number): string | null {
  if (offsetC === 0) return null;
  const n = Math.abs(offsetC);
  return offsetC > 0 ? `You run about ${n}° cold, so outfits lean warmer.` : `You run about ${n}° warm, so outfits lean lighter.`;
}
