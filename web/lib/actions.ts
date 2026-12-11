'use server';
import { setTimeout as sleep } from 'node:timers/promises';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getWeather } from '@ootd/adapters/weather.ts';
import * as repo from '@ootd/core/repo.ts';
import { addDays, occasionFor, validateWear } from '@ootd/core/rules.ts';
import { authMode, createSessionToken, passcodeMatches, safeNext, SESSION_COOKIE } from './auth';
import { getDb, getPhotos, getSettings, getToday, requireAuth } from './server';

// Every action is a public POST endpoint: each one checks the session and validates its input itself.

export type ActionResult = { ok: true; warnings?: string[]; outfitId?: number } | { ok: false; error: string };

const ids = (value: unknown): number[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50 || !value.every((v) => Number.isSafeInteger(v) && v > 0)) {
    throw new Error('Expected a list of item ids.');
  }
  return value as number[];
};
const id = (value: unknown): number => ids([value])[0]!;

/** Mutations change what every page shows (Today, Closet, the laundry count in the nav), so refresh them all. */
const refreshAll = () => revalidatePath('/', 'layout');

async function attempt(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  await requireAuth();
  try {
    return await fn();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ---- session ----

export async function login(_prev: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  if (authMode() !== 'locked') redirect('/');
  const passcode = process.env.OOTD_PASSCODE!;
  const input = form.get('passcode');
  if (typeof input !== 'string' || !passcodeMatches(input, passcode)) {
    await sleep(600 + Math.random() * 400); // slows guessing; the compare itself is constant-time
    return { error: 'That passcode didn’t match. Try again.' };
  }
  const { value, expires } = createSessionToken(passcode);
  (await cookies()).set(SESSION_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires,
  });
  redirect(safeNext(form.get('next')));
}

export async function logout(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect(authMode() === 'locked' ? '/login' : '/');
}

// ---- outfits ----

/** Same rules as `ootd wore`: unknown or retired ids are refused; dirty pieces and repeats are logged with warnings. */
export async function wearOutfit(itemIds: unknown, occasion: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const list = ids(itemIds);
    const [db, settings, date] = await Promise.all([getDb(), getSettings(), getToday()]);
    const [items, outfits] = await Promise.all([
      repo.listItems(db, { status: 'all' }),
      repo.listOutfits(db, { since: addDays(date, -settings.repeat_window_days - 1), until: date }),
    ]);
    const { errors, warnings } = validateWear(list, items, outfits, date, settings);
    if (errors.length) return { ok: false, error: errors.join(' ') };
    const outfit = await repo.insertOutfit(db, {
      worn_on: date,
      occasion: occasionFor(date, settings, typeof occasion === 'string' ? occasion.slice(0, 40) : undefined),
      weather: settings.city ? await getWeather(settings.city, date) : null,
      liked: false,
      item_ids: list,
    });
    refreshAll();
    return { ok: true, warnings, outfitId: outfit.id };
  });
}

export async function undoOutfit(outfitId: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const removed = await repo.deleteOutfit(await getDb(), id(outfitId));
    if (!removed) return { ok: false, error: 'That outfit was already removed.' };
    refreshAll();
    return { ok: true };
  });
}

export async function likeOutfit(outfitId: unknown, liked: unknown): Promise<ActionResult> {
  return attempt(async () => {
    await repo.setOutfitLiked(await getDb(), id(outfitId), liked === true);
    refreshAll();
    return { ok: true };
  });
}

/** "Not this piece today": leaves the item out of today's suggestions only. */
export async function skipToday(itemId: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const db = await getDb();
    const item = await repo.getItem(db, id(itemId));
    if (!item) return { ok: false, error: 'That piece no longer exists.' };
    await repo.insertRejection(db, { item_a: item.id, item_b: null, rejected_on: await getToday() });
    refreshAll();
    return { ok: true };
  });
}

// ---- closet ----

export async function laundryDone(itemIds: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const reset = await repo.resetWash(await getDb(), ids(itemIds));
    refreshAll();
    return { ok: true, warnings: [`${reset} ${reset === 1 ? 'piece' : 'pieces'} back in rotation.`] };
  });
}

export async function retireItem(itemId: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const db = await getDb();
    const item = await repo.getItem(db, id(itemId));
    if (!item) return { ok: false, error: 'That piece no longer exists.' };
    await repo.updateItem(db, item.id, { status: item.status === 'retired' ? 'active' : 'retired' });
    refreshAll();
    return { ok: true };
  });
}

/** Only never-worn pieces can be deleted (same rule as `ootd delete`); worn ones are retired to keep the history. */
export async function deleteItem(itemId: unknown): Promise<ActionResult> {
  const result = await attempt(async () => {
    const deleted = await repo.deleteUnwornItem(await getDb(), id(itemId));
    if (!deleted) return { ok: false, error: 'Pieces you’ve worn can’t be deleted. Retire it instead to keep its history.' };
    if (deleted.photo_pathname) await getPhotos().remove(deleted.photo_pathname).catch(() => {}); // an orphaned photo is harmless
    refreshAll();
    return { ok: true };
  });
  if (result.ok) redirect('/closet');
  return result;
}
