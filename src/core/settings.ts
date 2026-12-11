import { DEFAULT_SETTINGS } from './defaults.ts';
import type { Settings } from '../types.ts';

/** Stored settings over defaults; record-shaped settings merge key by key so a partial update keeps the rest. */
export function mergeSettings(stored: Partial<Settings>): Settings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, value] of Object.entries(stored)) {
    const base = out[key];
    const isRecord = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
    out[key] = isRecord(base) && isRecord(value) && key !== 'city' ? { ...(base as object), ...(value as object) } : value;
  }
  return out as unknown as Settings;
}
