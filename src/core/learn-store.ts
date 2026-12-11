// Storage for the learning layer: the feedback log and the one-row preference model. SQL is written to return
// identical shapes from PGlite and Neon (dates via to_char, jsonb sent as JSON text), as in repo.ts.
//
// feedback.features (jsonb) holds the row's OutfitFeatures (the outfit in item_ids). Pairwise rows (chosen,
// passed) add two keys there, since the table has no columns for them:
//   against: { item_ids, features }   the other side of the comparison
//   weight:  number                   1 = a full comparison, 0.5 = "wore something of their own"
// feedback.outfit_id is the logged outfit the signal came from (null for feel, skip, reject).
import { COMFORT_MAX_C, emptyPreferences, replay } from './learn.ts';
import type { FeedbackEvent } from './learn.ts';
import type { Belief, DateString, Db, FeedbackKind, OutfitFeatures, Preferences } from '../types.ts';

const isBelief = (b: unknown): b is Belief => {
  const x = b as Belief | null;
  return !!x && Number.isFinite(x.mean) && Number.isFinite(x.precision) && x.precision > 0;
};
const beliefs = (r: unknown): Record<string, Belief> =>
  Object.fromEntries(Object.entries(r && typeof r === 'object' ? r : {}).filter(([, b]) => isBelief(b)));

/**
 * The stored model, or emptyPreferences() when there's none. A stored model of another version is rebuilt
 * from the feedback log; a version-1 model has its broken beliefs reset to the prior (a NaN would stick forever).
 */
export async function loadPreferences(db: Db): Promise<Preferences> {
  const [row] = await db.query<{ value: Partial<Preferences> | null }>('select value from preferences where id = 1');
  if (!row) return emptyPreferences();
  const p = row.value;
  if (p?.version !== 1) return replay(await listFeedback(db));
  const empty = emptyPreferences();
  return {
    version: 1,
    weights: { ...empty.weights, ...beliefs(p.weights) },
    items: beliefs(p.items),
    signals: Number.isFinite(p.signals) && p.signals! > 0 ? p.signals! : 0,
    comfort_offset_c: Math.max(-COMFORT_MAX_C, Math.min(COMFORT_MAX_C, Number(p.comfort_offset_c) || 0)),
    updated_at: typeof p.updated_at === 'string' ? p.updated_at : empty.updated_at,
  };
}

/** Upserts the single row; stamps updated_at. */
export async function savePreferences(db: Db, prefs: Preferences): Promise<void> {
  await db.query(
    `insert into preferences (id, value, updated_at) values (1, $1::jsonb, now())
     on conflict (id) do update set value = excluded.value, updated_at = excluded.updated_at`,
    [JSON.stringify({ ...prefs, updated_at: new Date().toISOString() })],
  );
}

/**
 * Appends one signal to the log. Pairwise kinds need both outfits' features; a like needs its features.
 * `outfit_id` ties it to the logged outfit it came from; a second like of one outfit is ignored.
 */
export async function recordFeedback(db: Db, e: FeedbackEvent & { outfit_id?: number | null }): Promise<void> {
  const pairwise = e.kind === 'chosen' || e.kind === 'passed';
  if (pairwise && !(e.features && e.against)) throw new Error(`${e.kind} feedback needs the features of both outfits`);
  if (e.kind === 'liked' && !e.features) throw new Error('liked feedback needs the outfit features');
  const weight = e.weight ?? 1;
  if (!(weight > 0 && weight <= 1)) throw new Error(`feedback weight must be in (0, 1], got ${e.weight}`);
  const features = pairwise ? { ...e.features, against: e.against, weight } : e.features;
  await db.query(
    `insert into feedback (date, occasion, kind, item_ids, features, outfit_id) values ($1, $2, $3, $4::int[], $5::jsonb, $6)
     on conflict do nothing`,
    [e.date, e.occasion, e.kind, e.item_ids, features && JSON.stringify(features), e.outfit_id ?? null],
  );
}

/** Forgets the signals that came from one logged outfit (only its likes with `kind`); returns how many went. */
export async function deleteFeedback(db: Db, outfitId: number, kind?: FeedbackKind): Promise<number> {
  const rows = await db.query('delete from feedback where outfit_id = $1 and ($2::text is null or kind = $2::text) returning id', [outfitId, kind ?? null]);
  return rows.length;
}

/** One moment's suggestions as they were shown, best first. */
export type Shown = { item_ids: number[]; features: OutfitFeatures }[];

/** Stores what a moment offered; the latest view wins. */
export async function saveShown(db: Db, date: DateString, occasion: string, suggestions: Shown): Promise<void> {
  await db.query(
    `insert into shown_suggestions (date, occasion, suggestions) values ($1, $2, $3::jsonb)
     on conflict (date, occasion) do update set suggestions = excluded.suggestions, at = now()`,
    [date, occasion, JSON.stringify(suggestions)],
  );
}

/** What the moment last offered, or null when nothing was shown for it. */
export async function getShown(db: Db, date: DateString, occasion: string): Promise<Shown | null> {
  const [row] = await db.query<{ suggestions: Shown }>('select suggestions from shown_suggestions where date = $1 and occasion = $2', [date, occasion]);
  return row?.suggestions ?? null;
}

type Stored = OutfitFeatures & { against?: FeedbackEvent['against']; weight?: number };

/** The log, oldest first (in the order the model learned it), as `replay` takes it. `since` is inclusive. */
export async function listFeedback(db: Db, opts: { since?: DateString } = {}): Promise<FeedbackEvent[]> {
  const rows = await db.query<Omit<FeedbackEvent, 'features'> & { features: Stored | null }>(
    `select to_char(f.date, 'YYYY-MM-DD') as date, f.occasion, f.kind, f.item_ids, f.features
     from feedback f where ($1::date is null or f.date >= $1::date) order by f.id`,
    [opts.since ?? null],
  );
  return rows.map(({ features, ...r }) => {
    const { against = null, weight = 1, ...own } = features ?? ({} as Stored);
    return { ...r, features: features && own, against, weight };
  });
}

/**
 * How many decisions the model has learned from, for people: one per logged outfit (however many
 * comparisons it produced), one per skip. `Preferences.signals` is a weighted sum for the ramp instead.
 */
export async function countDecisions(db: Db): Promise<number> {
  const [row] = await db.query<{ n: number }>(
    `select count(distinct coalesce('o' || outfit_id::text, 'f' || id::text))::int as n
     from feedback where kind in ('chosen', 'passed', 'liked', 'rejected_item')`,
  );
  return row?.n ?? 0;
}
