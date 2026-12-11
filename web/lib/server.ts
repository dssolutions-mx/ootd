import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import { openDb } from '@ootd/adapters/db.ts';
import { openPhotoStore } from '@ootd/adapters/photos.ts';
import * as repo from '@ootd/core/repo.ts';
import { daysBetween, isDirty, todayIn } from '@ootd/core/rules.ts';
import { migrate } from '@ootd/core/schema.ts';
import { mergeSettings } from '@ootd/core/settings.ts';
import type { Db, Item, PhotoStore, Settings } from '@ootd/types.ts';
import { authMode, SESSION_COOKIE, verifySessionToken } from './auth';
import { swatchesFor } from './colors';
import type { Piece } from './piece';

// Vercel's Neon and Blob integrations set the generic names; the core only reads the namespaced ones.
const ootdEnv = (): NodeJS.ProcessEnv => ({
  ...process.env,
  OOTD_DATABASE_URL: process.env.OOTD_DATABASE_URL ?? process.env.DATABASE_URL,
  OOTD_BLOB_READ_WRITE_TOKEN: process.env.OOTD_BLOB_READ_WRITE_TOKEN ?? process.env.BLOB_READ_WRITE_TOKEN,
});

// One Db per server process, kept on globalThis so dev hot reloads reuse it (PGlite is locked to a single opener).
const shared = globalThis as typeof globalThis & { __ootdDb?: Promise<Db>; __ootdPhotos?: PhotoStore };

export function getDb(): Promise<Db> {
  shared.__ootdDb ??= openDb(ootdEnv())
    .then(async (db) => {
      await migrate(db); // idempotent; keeps a database made by an older CLI in step with this build
      return db;
    })
    .catch((err) => {
      shared.__ootdDb = undefined; // let the next request retry instead of caching the failure
      throw err;
    });
  return shared.__ootdDb;
}

export function getPhotos(): PhotoStore {
  return (shared.__ootdPhotos ??= openPhotoStore(ootdEnv()));
}

/** True when the request carries a valid session (or no passcode is needed). Never throws. */
export async function isAuthed(): Promise<boolean> {
  await connection(); // the passcode is read at request time, so nothing behind auth is ever prerendered at build
  const mode = authMode();
  if (mode === 'open') return true;
  if (mode === 'unconfigured') return false;
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value, process.env.OOTD_PASSCODE!);
}

/** For pages and server actions: sends anyone without a session to login (or setup). */
export async function requireAuth(): Promise<void> {
  if (await isAuthed()) return;
  redirect(authMode() === 'unconfigured' ? '/setup' : '/login');
}

export const getSettings = cache(async (): Promise<Settings> => mergeSettings(await repo.getStoredSettings(await getDb())));

export const getToday = cache(async (): Promise<string> => todayIn((await getSettings()).city?.timezone));

/** The client-safe view of an item: resolved swatches and a photo URL on our authenticated route. */
export function toPiece(item: Item, today: string): Piece {
  const { swatches, measured } = swatchesFor(item);
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    subcategory: item.subcategory,
    pattern: item.pattern,
    swatches,
    measured,
    photo: item.photo_pathname ? `/photo/${item.photo_pathname}` : null,
    lastWorn: item.last_worn_on,
    daysSince: item.last_worn_on ? daysBetween(item.last_worn_on, today) : null,
    wearCount: item.wear_count,
    dirty: isDirty(item),
    status: item.status,
  };
}

export const countDirty = cache(async () => (await repo.listItems(await getDb(), { status: 'active' })).filter(isDirty).length);
