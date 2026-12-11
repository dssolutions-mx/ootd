'use server';
import { revalidatePath } from 'next/cache';
import { saveGarmentPhoto } from '@ootd/adapters/cutout.ts';
import * as repo from '@ootd/core/repo.ts';
import { washLimitFor } from '@ootd/core/rules.ts';
import { parseItemPatch, parseNewItem } from '@ootd/core/validate.ts';
import { getDb, getPhotos, getSettings, requireAuth } from './server';

// Public POST endpoints like every action: each checks the session and validates the form itself.
// The form carries `item` (JSON, validated by the core) and optionally `photo` (a JPEG made in the browser).

export type ScanResult = { ok: true; id: number } | { ok: false; error: string; id?: number };

const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // matches serverActions.bodySizeLimit; the browser sends ~0.3–1.5 MB
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function readItem(form: FormData): unknown {
  const raw = form.get('item');
  if (typeof raw !== 'string') throw new Error('The piece’s details are missing.');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('The piece’s details didn’t arrive intact.');
  }
}

async function readPhoto(form: FormData): Promise<Buffer | null> {
  const photo = form.get('photo');
  if (photo === null) return null;
  if (!(photo instanceof Blob) || photo.size === 0) throw new Error('The photo didn’t arrive. Try saving again.');
  if (photo.size > MAX_PHOTO_BYTES) throw new Error('That photo is too large to upload.');
  const bytes = Buffer.from(await photo.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('The photo must be a JPEG.'); // the browser always sends one
  return bytes;
}

const refreshAll = () => revalidatePath('/', 'layout'); // Today, Closet and the nav's laundry count all change

/** Adds a scanned piece: validated like `ootd add`, washing defaulted from settings, then its photo stored. */
export async function saveScan(form: FormData): Promise<ScanResult> {
  await requireAuth();
  let item;
  let photo;
  try {
    item = parseNewItem(readItem(form));
    photo = await readPhoto(form);
  } catch (err) {
    return { ok: false, error: `Couldn’t save: ${message(err)}` };
  }

  const db = await getDb();
  let id: number;
  try {
    const wears_before_wash = item.wears_before_wash !== undefined ? item.wears_before_wash : washLimitFor(item.subcategory, item.category, await getSettings());
    id = (await repo.insertItem(db, { ...item, wears_before_wash })).id;
  } catch (err) {
    return { ok: false, error: `Couldn’t save the piece: ${message(err)}` };
  }
  refreshAll();
  if (!photo) return { ok: true, id };

  try {
    await repo.updateItem(db, id, await saveGarmentPhoto(getPhotos(), id, photo));
    refreshAll();
    return { ok: true, id };
  } catch (err) {
    return {
      ok: false,
      id,
      error: `The piece is saved with its colors, but its photo couldn’t be stored (${message(err)}). Open it, choose Edit, then Replace photo.`,
    };
  }
}

/** Edits a piece like `ootd edit`. A new photo is stored first, so if that fails nothing changes; the old photo is removed after. */
export async function saveEdit(itemId: unknown, form: FormData): Promise<ScanResult> {
  await requireAuth();
  if (!Number.isSafeInteger(itemId) || (itemId as number) <= 0) return { ok: false, error: 'That piece doesn’t exist.' };
  const id = itemId as number;
  let patch;
  let photo;
  try {
    patch = parseItemPatch(readItem(form));
    photo = await readPhoto(form);
  } catch (err) {
    return { ok: false, error: `Couldn’t save: ${message(err)}` };
  }

  const db = await getDb();
  const before = await repo.getItem(db, id);
  if (!before) return { ok: false, error: 'That piece no longer exists.' };

  let saved: { photo_pathname: string; cutout_pathname: string | null } | undefined;
  if (photo) {
    try {
      saved = await saveGarmentPhoto(getPhotos(), id, photo);
    } catch (err) {
      return { ok: false, error: `The new photo couldn’t be stored (${message(err)}). Nothing was changed.` };
    }
  }
  try {
    await repo.updateItem(db, id, { ...patch, ...saved });
  } catch (err) {
    if (saved) {
      await getPhotos().remove(saved.photo_pathname).catch(() => {});
      if (saved.cutout_pathname) await getPhotos().remove(saved.cutout_pathname).catch(() => {});
    }
    return { ok: false, error: `Couldn’t save the changes: ${message(err)}` };
  }
  if (saved && before.photo_pathname) await getPhotos().remove(before.photo_pathname).catch(() => {}); // an orphaned old photo is harmless
  if (saved && before.cutout_pathname) await getPhotos().remove(before.cutout_pathname).catch(() => {});
  refreshAll();
  return { ok: true, id };
}
