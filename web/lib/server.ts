import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '@ootd/adapters/db.ts';
import { openPhotoStore } from '@ootd/adapters/photos.ts';
import * as repo from '@ootd/core/repo.ts';
import { daysBetween, isDirty, todayIn } from '@ootd/core/rules.ts';
import { migrate } from '@ootd/core/schema.ts';
import { ootdHome } from '@ootd/core/paths.ts';
import { mergeSettings } from '@ootd/core/settings.ts';
import type { Db, Item, PhotoStore, Settings } from '@ootd/types.ts';
import { authMode, SESSION_COOKIE, verifySessionToken } from './auth';
import { swatchesFor } from './colors';
import type { Piece } from './piece';

// Same configuration as the CLI: $OOTD_HOME/.env fills gaps (it never overrides the real environment).
let envLoaded = false;
function loadOotdEnv() {
  if (envLoaded) return;
  envLoaded = true;
  const file = join(ootdHome(), '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

// The core only reads namespaced variables. On Vercel, the project's Neon and Blob integrations set the
// generic names and the project is dedicated to ootd, so those count there; anywhere else a generic
// DATABASE_URL may belong to another project and is ignored.
const ootdEnv = (): NodeJS.ProcessEnv => {
  loadOotdEnv();
  const onVercel = Boolean(process.env.VERCEL);
  const env = {
    ...process.env,
    OOTD_DATABASE_URL: process.env.OOTD_DATABASE_URL ?? (onVercel ? process.env.DATABASE_URL : undefined),
    OOTD_BLOB_READ_WRITE_TOKEN: process.env.OOTD_BLOB_READ_WRITE_TOKEN ?? (onVercel ? process.env.BLOB_READ_WRITE_TOKEN : undefined),
  };
  // Vercel's filesystem is thrown away between invocations: local mode there would silently lose the closet.
  if (process.env.VERCEL && (!env.OOTD_DATABASE_URL || !env.OOTD_BLOB_READ_WRITE_TOKEN)) {
    throw new Error(
      'On Vercel, ootd needs a Neon database (DATABASE_URL) and a private Blob store (BLOB_READ_WRITE_TOKEN) connected to the project. See docs/setup-web.md.',
    );
  }
  return env;
};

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

/**
 * The owner's day comes from their city's timezone. A deployed server's clock is UTC, so without a city an
 * evening outfit would be logged for tomorrow. Locally the machine's clock is the owner's, so it's fine.
 */
export const needsCity = cache(async (): Promise<boolean> => Boolean(process.env.VERCEL) && !(await getSettings()).city);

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
    cutout: item.cutout_pathname ? `/photo/${item.cutout_pathname}` : null,
    lastWorn: item.last_worn_on,
    daysSince: item.last_worn_on ? daysBetween(item.last_worn_on, today) : null,
    wearCount: item.wear_count,
    dirty: isDirty(item),
    status: item.status,
  };
}

export const countDirty = cache(async () => (await repo.listItems(await getDb(), { status: 'active' })).filter(isDirty).length);
