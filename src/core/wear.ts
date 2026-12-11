// The glue between logging what was worn and learning from it. Used by the CLI and the web app,
// so both teach the model the same way. The feedback log is the source of truth: after every change to it the
// stored model is rebuilt from the whole log (a few events a day, so cheap), so an undo forgets what it taught.
// shortcut: two racing writers can still save a replay that misses the other's row; the next signal repairs it.
// A version check on the preferences row would close that, if it ever matters.
import type { DateString, Db, DayPlan, Item, MomentPlan, Outfit, OutfitFeatures, Preferences, Settings } from '../types.ts';
import { featuresOf } from './compose.ts';
import { deleteFeedback, getShown, listFeedback, loadPreferences, recordFeedback, saveShown, savePreferences } from './learn-store.ts';
import { preferenceBonus, replay } from './learn.ts';
import * as repo from './repo.ts';
import { MAX_MOMENTS } from './validate.ts';
import { addDays, momentsFor, normalizeMoments, validateWear } from './rules.ts';
import { buildDay } from './today.ts';
import { getWeather } from '../adapters/weather.ts';

/** Rebuilds and stores the model from the whole feedback log. */
async function relearn(db: Db): Promise<Preferences> {
  const prefs = replay(await listFeedback(db));
  await savePreferences(db, prefs);
  return prefs;
}

/** Core pieces (top or one-piece, bottom, outerwear, shoes) as a set key; accessories are ignored, as when the composer compares outfits. */
function coreKeyIn(items: Item[]): (ids: number[]) => string {
  const accessories = new Set(items.filter((i) => i.category === 'accessory').map((i) => i.id));
  return (ids) => ids.filter((id) => !accessories.has(id)).toSorted((a, b) => a - b).join();
}

/** The composer's features for a logged outfit (e.g. one the owner put together), from a plan of its moment. */
async function featuresFor(db: Db, settings: Settings, outfit: Outfit, items: Item[]): Promise<OutfitFeatures> {
  const day = await buildDay(db, settings, { date: outfit.worn_on, occasions: [outfit.occasion] });
  return featuresOf(day.moments[0]!, outfit.item_ids, items);
}

/** Today's moments with the owner's learned taste and comfort applied (stable within a day: seeded by date and occasion). */
export async function planDay(db: Db, settings: Settings, opts: { date: DateString; occasions?: string[] }): Promise<DayPlan> {
  const prefs = await loadPreferences(db);
  return buildDay(db, settings, {
    ...opts,
    comfortOffsetC: prefs.comfort_offset_c,
    bonus: (occasion) => preferenceBonus(prefs, { seed: `${opts.date}:${occasion}` }),
  });
}

/** The moment a wear belongs to: the one asked for, else the first one not logged yet, else the first. */
export function pickMoment(day: DayPlan, occasion?: string): MomentPlan | undefined {
  if (occasion) return day.moments.find((m) => m.occasion === occasion);
  return day.moments.find((m) => !m.worn) ?? day.moments[0];
}

/** Remembers what each moment of `day` offered, best first, so a wear is learned against what the owner saw. The latest view wins. */
export async function rememberShown(db: Db, date: DateString, day: DayPlan): Promise<void> {
  for (const m of day.moments) await saveShown(db, date, m.occasion, m.suggestions.map((s) => ({ item_ids: s.item_ids, features: s.features })));
}

/**
 * Logs an outfit for one moment of a day. With `oncePerMoment`, a second outfit for the same moment is refused
 * (atomically: two taps at once log one). When it's for today, a moment the day didn't have is added to it, and
 * the choice is learned against what was shown for that moment (see rememberShown), matched on core pieces:
 * the suggestions ranked above it were passed over (weight 1); taking the top one is a mild win over the rest
 * (0.25); an outfit of their own beat all of them (0.5). Nothing shown, or no core piece: no comparison is learned.
 */
export async function logWear(
  db: Db,
  settings: Settings,
  opts: { date: DateString; today: DateString; occasion: string; item_ids: number[]; liked?: boolean; oncePerMoment?: boolean },
): Promise<{ outfit: Outfit; warnings: string[] }> {
  const { date, occasion, item_ids } = opts;
  const [items, recent] = await Promise.all([
    repo.listItems(db, { status: 'all' }),
    repo.listOutfits(db, { since: addDays(date, -settings.repeat_window_days - 1), until: date }),
  ]);
  const { errors, warnings } = validateWear(item_ids, items, recent, date, settings);
  if (errors.length) throw new Error(errors.join('; '));

  const outfit = await repo.insertOutfit(
    db,
    { worn_on: date, occasion, weather: settings.city ? await getWeather(settings.city, date) : null, liked: Boolean(opts.liked), item_ids },
    { onlyIfNoneFor: opts.oncePerMoment ? { date, occasion } : undefined },
  );
  if (!outfit) throw new Error(`An outfit is already logged for ${occasion} on ${date}. Change it instead of logging a second one.`);

  if (date === opts.today) {
    await keepInDay(db, settings, date, occasion);
    await learnChoice(db, settings, outfit, items);
  }
  if (opts.liked) await likeWorn(db, outfit, settings);
  return { outfit, warnings };
}

/** The day's moments: its stored override, else the routine's (as buildDay reads them). */
export async function dayMoments(db: Db, settings: Settings, date: DateString): Promise<string[]> {
  const stored = normalizeMoments(await repo.getDayPlan(db, date));
  return stored.length ? stored : momentsFor(date, settings);
}

/** A moment logged today that the day doesn't have joins the day's plan, so it stays visible and changeable. */
async function keepInDay(db: Db, settings: Settings, date: DateString, occasion: string): Promise<void> {
  const moments = await dayMoments(db, settings, date);
  if (!moments.includes(occasion) && moments.length < MAX_MOMENTS) await repo.setDayPlan(db, date, [...moments, occasion]);
}

async function learnChoice(db: Db, settings: Settings, outfit: Outfit, items: Item[]): Promise<void> {
  const coreKey = coreKeyIn(items);
  const key = coreKey(outfit.item_ids);
  const shown = key ? await getShown(db, outfit.worn_on, outfit.occasion) : null;
  if (!shown?.length) return;
  const rank = shown.findIndex((s) => coreKey(s.item_ids) === key);
  const comparisons =
    rank > 0 ? shown.slice(0, rank).map((s) => ({ s, weight: 1 }))
    : rank === 0 ? shown.slice(1).map((s) => ({ s, weight: 0.25 }))
    : shown.map((s) => ({ s, weight: 0.5 }));
  if (!comparisons.length) return;
  const features = rank >= 0 ? shown[rank]!.features : await featuresFor(db, settings, outfit, items);
  for (const { s, weight } of comparisons) {
    await recordFeedback(db, {
      date: outfit.worn_on, occasion: outfit.occasion, kind: 'chosen', item_ids: outfit.item_ids, features,
      against: { item_ids: s.item_ids, features: s.features }, weight, outfit_id: outfit.id,
    });
  }
  await relearn(db);
}

/** Undo: deletes a logged outfit (its wears come off the wash counts) and forgets what was learned from it. Null if it was already gone. */
export async function unlogWear(db: Db, outfitId: number): Promise<Outfit | null> {
  const outfit = await repo.deleteOutfit(db, outfitId);
  if (await deleteFeedback(db, outfitId)) await relearn(db);
  return outfit;
}

/** ❤️ on a logged outfit, learned once per outfit. An outfit with no core piece (just a watch) says nothing about taste. */
export async function likeWorn(db: Db, outfit: Outfit, settings: Settings): Promise<void> {
  const items = await repo.listItems(db, { status: 'all' });
  if (!coreKeyIn(items)(outfit.item_ids)) return;
  const features = await featuresFor(db, settings, outfit, items);
  await recordFeedback(db, { date: outfit.worn_on, occasion: outfit.occasion, kind: 'liked', item_ids: outfit.item_ids, features, outfit_id: outfit.id });
  await relearn(db);
}

/** Takes the ❤️ back: forgets what the like taught. */
export async function unlikeWorn(db: Db, outfitId: number): Promise<void> {
  if (await deleteFeedback(db, outfitId, 'liked')) await relearn(db);
}

/** "Not this piece today": a gentle nudge down for that piece. */
export async function skipPiece(db: Db, date: DateString, itemId: number): Promise<void> {
  await recordFeedback(db, { date, occasion: null, kind: 'rejected_item', item_ids: [itemId], features: null });
  await relearn(db);
}

/** "These two don't go together": the rules already avoid the pair; the log keeps it for replay. */
export async function rejectPair(db: Db, date: DateString, a: number, b: number): Promise<void> {
  await recordFeedback(db, { date, occasion: null, kind: 'rejected_pair', item_ids: [a, b], features: null });
}

/**
 * "Too cold" / "too warm": shifts the personal comfort offset by a degree, once per day and direction.
 * Feeling cold at the gym and again at the office is one cold day, not two degrees.
 */
export async function feel(db: Db, date: DateString, how: 'too_cold' | 'too_warm'): Promise<number> {
  const already = (await listFeedback(db, { since: date })).some((e) => e.date === date && e.kind === how);
  if (already) return (await loadPreferences(db)).comfort_offset_c;
  await recordFeedback(db, { date, occasion: null, kind: how, item_ids: [], features: null });
  return (await relearn(db)).comfort_offset_c;
}
