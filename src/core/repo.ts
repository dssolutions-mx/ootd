import { normalizeOverride, overrideActive } from './override.ts';
import type { Category, DateString, Db, Item, ItemPatch, MomentOverride, NewItem, Outfit, Rejection, Settings, Weather } from '../types.ts';

// Both drivers must return identical shapes, so dates, timestamps and counts are normalized in SQL.
// jsonb params are always sent as JSON text: node-postgres (Neon) would turn a JS array into a PG array literal.
const day = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;
const iso = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const ITEM_SELECT = `
  select i.id, i.name, i.category, i.subcategory, i.colors, i.palette, i.pattern, i.formality, i.warmth, i.seasons,
         i.wears_before_wash, i.wears_since_wash, i.status, i.photo_pathname, i.notes,
         ${iso('i.created_at')} as created_at,
         ${day('w.last_worn_on')} as last_worn_on, coalesce(w.wear_count, 0)::int as wear_count
  from items i
  left join (
    select oi.item_id, max(o.worn_on) as last_worn_on, count(distinct o.worn_on) as wear_count
    from outfit_items oi join outfits o on o.id = oi.outfit_id
    group by oi.item_id
  ) w on w.item_id = i.id`;

const ITEM_IDS = `coalesce((select array_agg(oi.item_id order by oi.item_id) from outfit_items oi where oi.outfit_id = o.id), '{}')`;
/** Columns of an Outfit from a row aliased `o`. */
const outfitCols = (itemIds = ITEM_IDS) =>
  `o.id, ${day('o.worn_on')} as worn_on, o.occasion, o.weather, o.liked, ${itemIds} as item_ids, ${iso('o.created_at')} as created_at`;

const ITEM_COLUMNS = new Set([
  'name', 'category', 'subcategory', 'colors', 'palette', 'pattern', 'formality', 'warmth', 'seasons',
  'wears_before_wash', 'notes', 'status', 'wears_since_wash', 'photo_pathname',
]);
const JSONB_COLUMNS = new Set(['palette']);

/** True when item `i` is in another outfit `o2` on `day` that was logged after its last wash: then it's the same day's wear. */
const wornThatDay = (day: string, notOutfit = 'null') => `exists (
  select 1 from outfit_items oi2 join outfits o2 on o2.id = oi2.outfit_id
  where oi2.item_id = i.id and o2.worn_on = ${day} and o2.id is distinct from ${notOutfit}
    and (i.washed_at is null or o2.created_at > i.washed_at))`;

// Filler words people say but items aren't named with ("my grey chinos").
const STOPWORDS = new Set(['my', 'the', 'a', 'an', 'that', 'this', 'these', 'those', 'one', 'pair', 'of']);

// ---- settings ----

export async function getStoredSettings(db: Db): Promise<Partial<Settings>> {
  const rows = await db.query<{ key: string; value: unknown }>('select key, value from settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setSetting(db: Db, key: string, value: unknown): Promise<void> {
  await db.query(
    'insert into settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value',
    [key, JSON.stringify(value)],
  );
}

// ---- items ----

export function listItems(
  db: Db,
  opts: { status?: 'active' | 'retired' | 'all'; category?: Category } = {},
): Promise<Item[]> {
  return db.query<Item>(
    `${ITEM_SELECT}
     where ($1::text = 'all' or i.status = $1::text) and ($2::text is null or i.category = $2::text)
     order by i.category, i.name, i.id`,
    [opts.status ?? 'active', opts.category ?? null],
  );
}

export async function getItem(db: Db, id: number): Promise<Item | null> {
  const [item] = await db.query<Item>(`${ITEM_SELECT} where i.id = $1`, [id]);
  return item ?? null;
}

/**
 * Deletes an item that has never been worn (a mistake or a sample), with its rejections, in one statement.
 * Returns null when the item doesn't exist or has wear history (retire those instead, to keep the history).
 */
export async function deleteUnwornItem(db: Db, id: number): Promise<Item | null> {
  const item = await getItem(db, id);
  if (!item || item.wear_count > 0) return null;
  const rows = await db.query<{ id: number }>(
    `with r as (delete from rejections where item_a = $1 or item_b = $1)
     delete from items i where i.id = $1 and not exists (select 1 from outfit_items oi where oi.item_id = $1)
     returning i.id`,
    [id],
  );
  return rows.length ? item : null;
}

/**
 * Every word must match somewhere (name, subcategory, notes or a color), case-insensitive,
 * so "navy shirt" finds "navy oxford shirt". Active items first.
 */
export function findItems(db: Db, text: string): Promise<Item[]> {
  const words = text.toLowerCase().split(/\s+/).filter((w) => w && !STOPWORDS.has(w));
  if (words.length === 0) return Promise.resolve([]);
  const patterns = words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  const where = patterns
    .map((_, n) => `(i.name ilike $${n + 1} or i.subcategory ilike $${n + 1} or i.notes ilike $${n + 1}
        or exists (select 1 from unnest(i.colors) c where c ilike $${n + 1}))`)
    .join(' and ');
  return db.query<Item>(`${ITEM_SELECT} where ${where} order by i.status = 'active' desc, i.category, i.name, i.id`, patterns);
}

export async function insertItem(db: Db, item: NewItem & { wears_before_wash: number | null }): Promise<Item> {
  const [row] = await db.query<{ id: number }>(
    `insert into items (name, category, subcategory, colors, pattern, formality, warmth, seasons, wears_before_wash, notes, palette)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb) returning id`,
    [
      item.name, item.category, item.subcategory, item.colors, item.pattern ?? 'solid',
      item.formality, item.warmth, item.seasons ?? [], item.wears_before_wash, item.notes ?? null,
      JSON.stringify(item.palette ?? []),
    ],
  );
  return (await getItem(db, row!.id))!;
}

/** Changes only the keys present in `patch` (undefined = leave as is, null = clear). */
export async function updateItem(
  db: Db,
  id: number,
  patch: ItemPatch & { photo_pathname?: string | null },
): Promise<Item> {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  // Keys become column names in the SQL, so only known columns get through.
  for (const [key] of entries) if (!ITEM_COLUMNS.has(key)) throw new Error(`unknown item field: ${key}`);
  if (entries.length) {
    await db.query(
      `update items set ${entries.map(([key], n) => `${key} = $${n + 2}${JSONB_COLUMNS.has(key) ? '::jsonb' : ''}`).join(', ')} where id = $1`,
      [id, ...entries.map(([key, v]) => (JSONB_COLUMNS.has(key) ? JSON.stringify(v) : v))],
    );
  }
  const item = await getItem(db, id);
  if (!item) throw new Error(`item ${id} not found`);
  return item;
}

// ---- outfits ----

/** Newest first. `since`/`until` are inclusive. */
export function listOutfits(db: Db, opts: { since?: DateString; until?: DateString } = {}): Promise<Outfit[]> {
  return db.query<Outfit>(
    `select ${outfitCols()} from outfits o
     where ($1::date is null or o.worn_on >= $1::date) and ($2::date is null or o.worn_on <= $2::date)
     order by o.worn_on desc, o.id desc`,
    [opts.since ?? null, opts.until ?? null],
  );
}

export async function getOutfit(db: Db, id: number): Promise<Outfit | null> {
  const [outfit] = await db.query<Outfit>(`select ${outfitCols()} from outfits o where o.id = $1`, [id]);
  return outfit ?? null;
}

/** The most recently logged outfit (highest id), which is what `undo` and `like` act on by default. */
export async function latestOutfit(db: Db): Promise<Outfit | null> {
  const [outfit] = await db.query<Outfit>(`select ${outfitCols()} from outfits o order by o.id desc limit 1`);
  return outfit ?? null;
}

type NewOutfit = { worn_on: DateString; occasion: string; weather: Weather | null; liked: boolean; item_ids: number[] };

/**
 * Logs the outfit, its items and their wash counts in one atomic statement. A piece already in another
 * outfit that day (office, then dinner) isn't counted twice: it's one wear. With `onlyIfNoneFor`, nothing
 * is logged (null) when that date and occasion already have an outfit: one outfit per moment.
 */
export function insertOutfit(db: Db, o: NewOutfit): Promise<Outfit>;
export function insertOutfit(db: Db, o: NewOutfit, opts: { onlyIfNoneFor?: { date: DateString; occasion: string } }): Promise<Outfit | null>;
export async function insertOutfit(
  db: Db,
  o: NewOutfit,
  opts: { onlyIfNoneFor?: { date: DateString; occasion: string } } = {},
): Promise<Outfit | null> {
  // CTEs share one snapshot, so the new outfit_items are read from new_oi's RETURNING, not the table.
  const [outfit] = await db.query<Outfit>(
    `with new_o as (
       insert into outfits (worn_on, occasion, weather, liked)
       select $1::date, $2::text, $3::jsonb, $4::boolean
       where $6::date is null or not exists (select 1 from outfits where worn_on = $6::date and occasion = $7::text)
       returning *
     ), new_oi as (
       insert into outfit_items (outfit_id, item_id)
       select distinct new_o.id, x from new_o, unnest($5::int[]) x
       returning item_id
     ), washed as (
       update items i set wears_since_wash = i.wears_since_wash + 1
       where i.id = any($5::int[]) and exists (select 1 from new_o) and not ${wornThatDay('$1::date')}
       returning i.id
     )
     select ${outfitCols(`coalesce((select array_agg(item_id order by item_id) from new_oi), '{}')`)} from new_o o`,
    [o.worn_on, o.occasion, o.weather && JSON.stringify(o.weather), o.liked, o.item_ids, opts.onlyIfNoneFor?.date ?? null, opts.onlyIfNoneFor?.occasion ?? null],
  );
  return outfit ?? null;
}

/**
 * Deletes the outfit and gives its items one wear back (never below 0), in one atomic statement. A piece
 * another outfit that day still has keeps its wear.
 */
export async function deleteOutfit(db: Db, id: number): Promise<Outfit | null> {
  // The statement snapshot still sees the outfit_items rows the cascade removes, so item_ids survive.
  const [outfit] = await db.query<Outfit>(
    `with gone as (
       delete from outfits where id = $1 returning *
     ), unwashed as (
       -- Only wears counted since the item's last wash come off: undoing an old outfit after laundry
       -- must not make a freshly worn item look clean.
       update items i set wears_since_wash = greatest(i.wears_since_wash - 1, 0)
       from gone g
       where i.id in (select item_id from outfit_items where outfit_id = $1)
         and (i.washed_at is null or i.washed_at < g.created_at)
         and not ${wornThatDay('g.worn_on', 'g.id')}
       returning i.id
     )
     select ${outfitCols()} from gone o`,
    [id],
  );
  return outfit ?? null;
}

export async function setOutfitLiked(db: Db, id: number, liked: boolean): Promise<Outfit> {
  const [outfit] = await db.query<Outfit>(
    `with changed as (update outfits set liked = $2 where id = $1 returning *) select ${outfitCols()} from changed o`,
    [id, liked],
  );
  if (!outfit) throw new Error(`outfit ${id} not found`);
  return outfit;
}

// ---- day plans ----

/** Today's moments when they differ from the routine ("dinner tonight"), or null. */
export async function getDayPlan(db: Db, date: DateString): Promise<string[] | null> {
  const [row] = await db.query<{ occasions: string[] }>('select occasions from day_plans where date = $1', [date]);
  return row?.occasions ?? null;
}

/** Stores the day's moments; null removes the override (back to the routine). */
export async function listMomentOverrides(db: Db, date: DateString): Promise<Record<string, MomentOverride>> {
  const rows = await db.query<{ occasion: string; value: MomentOverride }>('select occasion, value from moment_overrides where date = $1', [date]);
  return Object.fromEntries(rows.map((r) => [r.occasion, normalizeOverride(r.value)]));
}

/** null, or an override with nothing set, deletes the row. */
export async function setMomentOverride(db: Db, date: DateString, occasion: string, override: MomentOverride | null): Promise<void> {
  const value = override ? normalizeOverride(override) : null;
  if (!value || !overrideActive(value)) {
    await db.query('delete from moment_overrides where date = $1 and occasion = $2', [date, occasion]);
    return;
  }
  await db.query(
    `insert into moment_overrides (date, occasion, value) values ($1, $2, $3::jsonb)
     on conflict (date, occasion) do update set value = excluded.value`,
    [date, occasion, JSON.stringify(value)],
  );
}

export async function setDayPlan(db: Db, date: DateString, occasions: string[] | null): Promise<void> {
  if (occasions === null) await db.query('delete from day_plans where date = $1', [date]);
  else
    await db.query(
      'insert into day_plans (date, occasions) values ($1, $2) on conflict (date) do update set occasions = excluded.occasions',
      [date, occasions],
    );
}

// ---- rejections ----

const REJECTION_COLS = `id, item_a, item_b, ${day('rejected_on')} as rejected_on`;

export async function insertRejection(
  db: Db,
  r: { item_a: number; item_b: number | null; rejected_on: DateString },
): Promise<Rejection> {
  const [rejection] = await db.query<Rejection>(
    `insert into rejections (item_a, item_b, rejected_on) values ($1, $2, $3) returning ${REJECTION_COLS}`,
    [r.item_a, r.item_b, r.rejected_on],
  );
  return rejection!;
}

export function listRejections(db: Db): Promise<Rejection[]> {
  return db.query<Rejection>(`select ${REJECTION_COLS} from rejections order by id`);
}

// ---- laundry & wear log ----

/** Sets wears_since_wash to 0 for the given items (all items when none are given); returns how many rows matched. */
export async function resetWash(db: Db, ids?: number[]): Promise<number> {
  const [row] = await db.query<{ n: number }>(
    `with reset as (
       update items set wears_since_wash = 0, washed_at = now() where $1::int[] is null or id = any($1::int[]) returning 1
     ) select count(*)::int as n from reset`,
    [ids?.length ? ids : null],
  );
  return row!.n;
}

/** Days the item was worn, newest first (two outfits on one day are one wear). */
export async function recentWears(db: Db, itemId: number, limit = 10): Promise<DateString[]> {
  const rows = await db.query<{ worn_on: DateString }>(
    `select ${day('o.worn_on')} as worn_on
     from outfits o join outfit_items oi on oi.outfit_id = o.id
     where oi.item_id = $1
     group by o.worn_on
     order by o.worn_on desc
     limit $2`,
    [itemId, limit],
  );
  return rows.map((r) => r.worn_on);
}

// ---- login throttle (web app) ----

/**
 * Counts a login attempt in the current window and returns how many there have been in it, this one
 * included. One upserted row under its row lock: parallel attempts each get a distinct count.
 */
export async function noteLoginAttempt(db: Db, windowMinutes: number): Promise<number> {
  const [row] = await db.query<{ attempts: number }>(
    `insert into login_throttle (id, window_start, attempts) values (1, now(), 1)
     on conflict (id) do update set
       attempts = case when login_throttle.window_start < now() - make_interval(mins => $1) then 1 else login_throttle.attempts + 1 end,
       window_start = case when login_throttle.window_start < now() - make_interval(mins => $1) then now() else login_throttle.window_start end
     returning attempts`,
    [windowMinutes],
  );
  return row!.attempts;
}

export async function clearLoginAttempts(db: Db): Promise<void> {
  await db.query('update login_throttle set attempts = 0');
}
