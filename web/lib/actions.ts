'use server';
import { setTimeout as sleep } from 'node:timers/promises';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import * as repo from '@ootd/core/repo.ts';
import { normalizeOverride } from '@ootd/core/override.ts';
import { momentsFor, normalizeMoments } from '@ootd/core/rules.ts';
import type { MomentOverride } from '@ootd/types.ts';
import { MAX_MOMENTS, parseMoments } from '@ootd/core/validate.ts';
import { feel, likeWorn, logWear, skipPiece, unlikeWorn, unlogWear } from '@ootd/core/wear.ts';
import type { Db, Settings } from '@ootd/types.ts';
import { authMode, createSessionToken, passcodeMatches, safeNext, SESSION_COOKIE } from './auth';
import { capitalize } from './piece';
import { getDb, getPhotos, getSettings, getToday, needsCity, requireAuth } from './server';

// Every action is a public POST endpoint: each one checks the session and validates its input itself.

export type ActionResult = { ok: true; warnings?: string[]; outfitId?: number } | { ok: false; error: string };

const ids = (value: unknown, max = 50): number[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > max || !value.every((v) => Number.isSafeInteger(v) && v > 0)) {
    throw new Error('Expected a list of item ids.');
  }
  return value as number[];
};

const CITY_FIRST = 'Set your city in Settings first: it decides when your day starts, as well as the weather.';
const id = (value: unknown): number => ids([value])[0]!;

/** Mutations change what every page shows (Today, Closet, the laundry count in the nav), so refresh them all. */
const refreshAll = () => revalidatePath('/', 'layout');

/** Saves or clears one moment's formality, temperature, rain and mood for today only. */
export async function setMomentOverride(occasion: unknown, patch: unknown): Promise<ActionResult> {
  return attempt(async () => {
    if (typeof occasion !== 'string' || !occasion.trim()) return { ok: false, error: 'Which moment?' };
    const name = occasion.trim().toLowerCase();
    const settings = await getSettings();
    if (!Object.hasOwn(settings.occasions, name)) return { ok: false, error: `${capitalize(name)} isn’t one of your occasions.` };
    const today = await getToday();
    const db = await getDb();
    if (patch == null) {
      await repo.setMomentOverride(db, today, name, null);
      refreshAll();
      return { ok: true };
    }
    if (typeof patch !== 'object') return { ok: false, error: 'Those settings aren’t valid.' };
    await repo.setMomentOverride(db, today, name, normalizeOverride(patch as Partial<MomentOverride>));
    refreshAll();
    return { ok: true };
  });
}

async function attempt(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  await requireAuth();
  try {
    return await fn();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ---- session ----

const LOGIN_WINDOW_MINUTES = 10;
const LOGIN_ATTEMPTS_PER_WINDOW = 20;

export async function login(_prev: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  if (authMode() !== 'locked') redirect('/');
  const passcode = process.env.OOTD_PASSCODE!;
  const input = form.get('passcode');
  // One owner, so one global budget: counted in the database, it holds across parallel requests and server instances.
  const db = await getDb();
  if ((await repo.noteLoginAttempt(db, LOGIN_WINDOW_MINUTES)) > LOGIN_ATTEMPTS_PER_WINDOW) {
    await sleep(600 + Math.random() * 400);
    return { error: `Too many tries. Wait ${LOGIN_WINDOW_MINUTES} minutes and try again.` };
  }
  if (typeof input !== 'string' || input.length > 256 || !passcodeMatches(input, passcode)) {
    await sleep(600 + Math.random() * 400); // the compare itself is constant-time
    return { error: 'That passcode didn’t match. Try again.' };
  }
  await repo.clearLoginAttempts(db);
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

// ---- the day: outfits, moments, feedback ----

/** Anything keyed by today's date: on a deployment, today only makes sense once the city sets the time zone. */
async function todayForWrite(): Promise<string> {
  if (await needsCity()) throw new Error(CITY_FIRST);
  return getToday();
}

const moment = (value: unknown): string => {
  const [o] = parseMoments('occasion', typeof value === 'string' ? value : '');
  if (o!.length > 40) throw new Error('That occasion name is too long.');
  return o!;
};

/** Stores today's moments; a list equal to the routine clears the override, so the day follows the week again. */
async function storeMoments(db: Db, settings: Settings, date: string, list: string[]): Promise<void> {
  await repo.setDayPlan(db, date, list.join() === momentsFor(date, settings).join() ? null : list);
}

/** Today's stored moments, else the routine's (as buildDay reads them). */
async function currentMoments(db: Db, settings: Settings, date: string): Promise<string[]> {
  const stored = normalizeMoments(await repo.getDayPlan(db, date));
  return stored.length ? stored : momentsFor(date, settings);
}

/**
 * Logs one moment's outfit and learns from the choice. Same rules as `ootd wore`: unknown or retired ids are
 * refused; dirty pieces and repeats are logged with warnings. One outfit per moment: a stale tab or a second
 * phone must not double-count wears.
 */
export async function wearOutfit(itemIds: unknown, occasion: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const list = ids(itemIds);
    const o = moment(occasion);
    const date = await todayForWrite();
    const [db, settings] = await Promise.all([getDb(), getSettings()]);
    const { outfit, warnings } = await logWear(db, settings, { date, today: date, occasion: o, item_ids: list, oncePerMoment: true });
    refreshAll();
    return { ok: true, warnings, outfitId: outfit.id };
  });
}

export async function undoOutfit(outfitId: unknown): Promise<ActionResult> {
  return attempt(async () => {
    // Also forgets what ootd learned from it: an undone mis-tap mustn't become a preference.
    const removed = await unlogWear(await getDb(), id(outfitId));
    if (!removed) return { ok: false, error: 'That outfit was already removed.' };
    refreshAll();
    return { ok: true };
  });
}

/** "Change": clears what was logged for one moment today (wash counts included), whichever tab or device logged it. */
export async function clearMoment(occasion: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const o = moment(occasion);
    const [db, date] = await Promise.all([getDb(), todayForWrite()]);
    const logged = await repo.listOutfits(db, { since: date, until: date });
    for (const outfit of logged.filter((x) => x.occasion === o)) await unlogWear(db, outfit.id); // and what was learned from it
    refreshAll();
    return { ok: true };
  });
}

/** Sets the state asked for (not a toggle). Turning a like on also teaches the model. */
export async function likeOutfit(outfitId: unknown, liked: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const [db, settings] = await Promise.all([getDb(), getSettings()]);
    const before = await repo.getOutfit(db, id(outfitId));
    if (!before) return { ok: false, error: 'That outfit no longer exists.' };
    const after = await repo.setOutfitLiked(db, before.id, liked === true);
    if (after.liked && !before.liked) await likeWorn(db, after, settings);
    if (!after.liked && before.liked) await unlikeWorn(db, after.id);
    refreshAll();
    return { ok: true };
  });
}

/** "Not this piece today": leaves the item out of today's suggestions and nudges it down a little. */
export async function skipToday(itemId: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const db = await getDb();
    const item = await repo.getItem(db, id(itemId));
    if (!item) return { ok: false, error: 'That piece no longer exists.' };
    const date = await todayForWrite();
    await repo.insertRejection(db, { item_a: item.id, item_b: null, rejected_on: date });
    await skipPiece(db, date, item.id);
    refreshAll();
    return { ok: true };
  });
}

/** "Too cold" / "too warm": shifts how warmly every moment is dressed from now on. */
export async function feelOutfit(how: unknown): Promise<ActionResult> {
  return attempt(async () => {
    if (how !== 'too_cold' && how !== 'too_warm') return { ok: false, error: 'Expected too cold or too warm.' };
    await feel(await getDb(), await todayForWrite(), how);
    refreshAll();
    return { ok: true };
  });
}

/** Today's moments, in order (also the undo of add, remove and reset). */
export async function setMoments(occasions: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const list = parseMoments('moments', occasions).map(moment);
    const [db, settings, date] = await Promise.all([getDb(), getSettings(), todayForWrite()]);
    await storeMoments(db, settings, date, list);
    refreshAll();
    return { ok: true };
  });
}

/** "Dinner tonight": adds a moment at the end of today. */
export async function addMoment(occasion: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const o = moment(occasion);
    const [db, settings, date] = await Promise.all([getDb(), getSettings(), todayForWrite()]);
    const current = await currentMoments(db, settings, date);
    if (current.includes(o)) return { ok: false, error: `${capitalize(o)} is already part of today.` };
    if (current.length >= MAX_MOMENTS) return { ok: false, error: `A day holds up to ${MAX_MOMENTS} moments. Remove one first.` };
    await storeMoments(db, settings, date, parseMoments('moments', [...current, o]));
    refreshAll();
    return { ok: true };
  });
}

/** Takes a moment off today. A moment with a logged outfit stays: change the outfit first. */
export async function removeMoment(occasion: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const o = moment(occasion);
    const [db, settings, date] = await Promise.all([getDb(), getSettings(), todayForWrite()]);
    const current = await currentMoments(db, settings, date);
    if (!current.includes(o)) return { ok: false, error: `${capitalize(o)} isn’t part of today.` };
    if (current.length === 1) return { ok: false, error: 'A day needs at least one moment. Add another first.' };
    const logged = await repo.listOutfits(db, { since: date, until: date });
    if (logged.some((x) => x.occasion === o)) return { ok: false, error: `You logged an outfit for ${o}. Change it before removing the moment.` };
    await storeMoments(db, settings, date, current.filter((x) => x !== o));
    refreshAll();
    return { ok: true };
  });
}

/** Back to the usual day for this weekday. */
export async function resetMoments(): Promise<ActionResult> {
  return attempt(async () => {
    const [db, date] = await Promise.all([getDb(), todayForWrite()]);
    await repo.setDayPlan(db, date, null);
    refreshAll();
    return { ok: true };
  });
}

// ---- closet ----

export async function laundryDone(itemIds: unknown): Promise<ActionResult> {
  return attempt(async () => {
    const reset = await repo.resetWash(await getDb(), ids(itemIds, 5000));
    refreshAll();
    return { ok: true, warnings: [`${reset} ${reset === 1 ? 'piece' : 'pieces'} back in rotation.`] };
  });
}

/** Sets the status the owner asked for (not a toggle), so a second, stale tab can't flip it back. */
export async function retireItem(itemId: unknown, retired: unknown): Promise<ActionResult> {
  return attempt(async () => {
    if (typeof retired !== 'boolean') return { ok: false, error: 'Expected retire or return to rotation.' };
    const db = await getDb();
    const item = await repo.getItem(db, id(itemId));
    if (!item) return { ok: false, error: 'That piece no longer exists.' };
    await repo.updateItem(db, item.id, { status: retired ? 'retired' : 'active' });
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
