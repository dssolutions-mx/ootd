'use server';
import { revalidatePath } from 'next/cache';
import { geocodeCity } from '@ootd/adapters/weather.ts';
import { DEFAULT_SETTINGS } from '@ootd/core/defaults.ts';
import * as repo from '@ootd/core/repo.ts';
import { mergeSettings } from '@ootd/core/settings.ts';
import { parseSettingValue } from '@ootd/core/validate.ts';
import type { City } from '@ootd/types.ts';
import { getDb, requireAuth } from './server';

// Public POST endpoints like every server action: each checks the session and validates with the core's own rules.

export type SettingsResult = { ok: true } | { ok: false; error: string };
export type CityResult = { ok: true; city: City } | { ok: false; error: string };

const EDITABLE = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'city'); // city is geocoded, never taken from the client

/** The core speaks to agents ("occasions.office: min is above max"); say it in the form's terms ("Office: the first number is higher than the second."). */
const friendly = (msg: string) => {
  const out = msg
    .replace(/^\w+\[(\d+)\]\.?/, (_, n: string) => `Row ${Number(n) + 1}: `)
    .replace(/^(occasions|routine|wash_defaults)\./, '')
    .replace(/:? min is above max$/, ': the first number is higher than the second.');
  return out.charAt(0).toUpperCase() + out.slice(1);
};

async function attempt<T extends { ok: true }>(fn: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  await requireAuth();
  try {
    return await fn();
  } catch (err) {
    return { ok: false, error: friendly(err instanceof Error ? err.message : String(err)) };
  }
}

/** Validates every key first, then saves them all, so a section never half-saves. */
export async function saveSettings(patch: unknown): Promise<SettingsResult> {
  return attempt(async () => {
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) throw new Error('Expected settings to save.');
    const db = await getDb();
    const current = mergeSettings(await repo.getStoredSettings(db));
    const parsed = Object.entries(patch).map(([key, value]) => {
      if (!EDITABLE.includes(key)) throw new Error(`Unknown setting ${key}.`);
      return [key, parseSettingValue(key, value, current)] as const;
    });
    for (const [key, value] of parsed) await repo.setSetting(db, key, value);
    revalidatePath('/', 'layout'); // routine, occasions and windows change Today, Closet and Insights
    return { ok: true as const };
  });
}

/** Stores the defaults explicitly, so a reset also drops added occasions and wash rows (stored records merge over defaults). */
export async function resetSettings(keys: unknown): Promise<SettingsResult> {
  return attempt(async () => {
    if (!Array.isArray(keys) || keys.length === 0 || !keys.every((k) => EDITABLE.includes(k))) throw new Error('Expected settings to reset.');
    const db = await getDb();
    for (const key of keys as (keyof typeof DEFAULT_SETTINGS)[]) await repo.setSetting(db, key, DEFAULT_SETTINGS[key]);
    revalidatePath('/', 'layout');
    return { ok: true as const };
  });
}

const placeName = (query: unknown) => {
  if (typeof query !== 'string' || !query.trim() || query.length > 100) throw new Error('Type a city name, e.g. Lisbon.');
  return query.trim();
};

/** Looks the city up so the owner can confirm the match before saving. */
export async function findCity(query: unknown): Promise<CityResult> {
  return attempt(async () => ({ ok: true as const, city: await geocodeCity(placeName(query)) }));
}

/** Geocodes again on the server rather than trusting coordinates from the client. */
export async function saveCity(query: unknown): Promise<CityResult> {
  return attempt(async () => {
    const city = await geocodeCity(placeName(query));
    await repo.setSetting(await getDb(), 'city', city);
    revalidatePath('/', 'layout'); // the timezone decides what "today" is everywhere
    return { ok: true as const, city };
  });
}
