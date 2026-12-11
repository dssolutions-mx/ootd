import { MOODS } from '../types.ts';
import type { MomentOverride, Mood } from '../types.ts';

export { MOODS };

export function emptyOverride(): MomentOverride {
  return { formality_min: null, formality_max: null, temp_c: null, rain: null, mood: null };
}

/** True when this moment is not using the forecast and the occasion's usual range. */
export function overrideActive(o: MomentOverride | null | undefined): boolean {
  if (!o) return false;
  return o.formality_min != null || o.formality_max != null || o.temp_c != null || o.rain != null || o.mood != null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Drops unknown moods and out-of-range numbers. A min above the max is swapped. */
export function normalizeOverride(raw: Partial<MomentOverride> | null | undefined): MomentOverride {
  const o = emptyOverride();
  if (!raw) return o;
  const formality = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(clamp(n, 1, 5)));
  o.formality_min = formality(raw.formality_min);
  o.formality_max = formality(raw.formality_max);
  if (o.formality_min != null && o.formality_max != null && o.formality_min > o.formality_max) {
    [o.formality_min, o.formality_max] = [o.formality_max, o.formality_min];
  }
  o.temp_c = raw.temp_c == null || !Number.isFinite(raw.temp_c) ? null : Math.round(clamp(raw.temp_c, -40, 50) * 10) / 10;
  o.rain = raw.rain == null || !Number.isFinite(raw.rain) ? null : Math.round(clamp(raw.rain, 0, 100));
  o.mood = raw.mood && (MOODS as readonly string[]).includes(raw.mood) ? (raw.mood as Mood) : null;
  return o;
}

export function parseFormalityRange(text: string): { min: number; max: number } {
  const match = /^([1-5])-([1-5])$/.exec(text.trim());
  if (!match) throw new Error('--formality must look like 3-4 (min-max, each 1 to 5)');
  const min = Number(match[1]);
  const max = Number(match[2]);
  return min <= max ? { min, max } : { min: max, max: min };
}

export function parseTemp(text: string): number {
  const n = Number(text);
  if (!Number.isFinite(n) || n < -40 || n > 50) throw new Error('--temp must be a °C between -40 and 50');
  return Math.round(n * 10) / 10;
}

export function parseRain(text: string): number {
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('--rain must be a chance from 0 to 100');
  return Math.round(n);
}

export function parseMood(text: string): Mood {
  const mood = text.trim().toLowerCase();
  if (!(MOODS as readonly string[]).includes(mood)) throw new Error(`--mood must be one of ${MOODS.join(', ')}`);
  return mood as Mood;
}
