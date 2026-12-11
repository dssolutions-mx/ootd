import { DEFAULT_SETTINGS } from './defaults.ts';
import { normalizeMoments } from './rules.ts';
import type { Settings } from '../types.ts';

/** Stored settings over defaults; record-shaped settings merge key by key so a partial update keeps the rest. */
export function mergeSettings(stored: Partial<Settings>): Settings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, value] of Object.entries(stored)) {
    const base = out[key];
    const isRecord = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
    out[key] = isRecord(base) && isRecord(value) && key !== 'city' ? { ...(base as object), ...(value as object) } : value;
  }
  const s = out as unknown as Settings;
  // A legacy routine stored one occasion per weekday: that's a one-moment day.
  s.routine = Object.fromEntries(Object.entries(s.routine ?? {}).map(([d, m]) => [d, normalizeMoments(m)])) as Settings['routine'];
  // Occasions saved before the active/evening flags existed pick them up from the defaults.
  const defaults = DEFAULT_SETTINGS.occasions;
  s.occasions = Object.fromEntries(
    Object.entries(s.occasions ?? {}).map(([k, def]) => [k, Object.hasOwn(defaults, k) ? { ...defaults[k], ...def } : def]),
  );
  return s;
}
