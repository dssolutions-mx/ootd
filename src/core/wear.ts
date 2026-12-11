// The glue between logging what was worn and learning from it. Used by the CLI and the web app,
// so both teach the model the same way.
import type { DateString, Db, DayPlan, MomentPlan, Outfit, Settings } from '../types.ts';
import { featuresOf } from './compose.ts';
import { listFeedback, loadPreferences, recordFeedback, savePreferences } from './learn-store.ts';
import { preferenceBonus, updateComfort, updateLiked, updatePairwise, updateRejectedItem } from './learn.ts';
import * as repo from './repo.ts';
import { addDays, validateWear } from './rules.ts';
import { buildDay } from './today.ts';
import { getWeather } from '../adapters/weather.ts';

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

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

/**
 * Logs an outfit for one moment of a day and, when it's for today, learns from the choice: the outfit
 * beat the suggestions ranked above it (the owner saw and passed them), or, if they put it together
 * themselves, it beat all of them at half weight.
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
  if (opts.oncePerMoment && recent.some((o) => o.worn_on === date && o.occasion === occasion)) {
    throw new Error(`An outfit is already logged for ${occasion} on ${date}. Change it instead of logging a second one.`);
  }
  const { errors, warnings } = validateWear(item_ids, items, recent, date, settings);
  if (errors.length) throw new Error(errors.join('; '));

  // What was on offer for this moment, computed before the wear changes the history.
  const learning = date === opts.today;
  const day = learning ? await planDay(db, settings, { date, occasions: await momentsIncluding(db, settings, date, occasion) }) : null;
  const moment = day?.moments.find((m) => m.occasion === occasion) ?? null;

  const outfit = await repo.insertOutfit(db, {
    worn_on: date,
    occasion,
    weather: settings.city ? await getWeather(settings.city, date) : null,
    liked: Boolean(opts.liked),
    item_ids,
  });

  if (moment && moment.suggestions.length) {
    let prefs = await loadPreferences(db);
    const rank = moment.suggestions.findIndex((s) => sameSet(s.item_ids, item_ids));
    const winner = { item_ids, features: rank >= 0 ? moment.suggestions[rank]!.features : featuresOf(moment, item_ids, items) };
    // Ranked above the choice: shown and passed over (full weight). Their own outfit: it beat all three (half weight).
    // Taking the top one: a mild win over the alternatives, so the model doesn't only learn from disagreements.
    const comparisons =
      rank > 0 ? moment.suggestions.slice(0, rank).map((s) => ({ s, weight: 1 }))
      : rank === 0 ? moment.suggestions.slice(1).map((s) => ({ s, weight: 0.25 }))
      : moment.suggestions.map((s) => ({ s, weight: 0.5 }));
    for (const { s: loser, weight } of comparisons) {
      prefs = updatePairwise(prefs, winner, { item_ids: loser.item_ids, features: loser.features }, weight);
      await recordFeedback(db, { date, occasion, kind: 'chosen', item_ids, features: winner.features, against: { item_ids: loser.item_ids, features: loser.features }, weight });
    }
    if (opts.liked) {
      prefs = updateLiked(prefs, winner);
      await recordFeedback(db, { date, occasion, kind: 'liked', item_ids, features: winner.features });
    }
    await savePreferences(db, prefs);
  }
  return { outfit, warnings };
}

/** The day's moments, with `occasion` added if the owner logged something for a moment that wasn't planned. */
async function momentsIncluding(db: Db, settings: Settings, date: DateString, occasion: string): Promise<string[] | undefined> {
  const stored = await repo.getDayPlan(db, date);
  const base = stored ?? (await buildDay(db, settings, { date })).occasions;
  return base.includes(occasion) ? base : [...base, occasion];
}

/** ❤️ on a logged outfit. */
export async function likeWorn(db: Db, outfit: Outfit, settings: Settings): Promise<void> {
  const items = await repo.listItems(db, { status: 'all' });
  const day = await buildDay(db, settings, { date: outfit.worn_on, occasions: [outfit.occasion] });
  const features = featuresOf(day.moments[0]!, outfit.item_ids, items);
  await savePreferences(db, updateLiked(await loadPreferences(db), { item_ids: outfit.item_ids, features }));
  await recordFeedback(db, { date: outfit.worn_on, occasion: outfit.occasion, kind: 'liked', item_ids: outfit.item_ids, features });
}

/** "Not this piece today": a gentle nudge down for that piece. */
export async function skipPiece(db: Db, date: DateString, itemId: number): Promise<void> {
  await savePreferences(db, updateRejectedItem(await loadPreferences(db), itemId));
  await recordFeedback(db, { date, occasion: null, kind: 'rejected_item', item_ids: [itemId], features: null });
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
  const current = await loadPreferences(db);
  const already = (await listFeedback(db, { since: date })).some((e) => e.date === date && e.kind === how);
  if (already) return current.comfort_offset_c;
  const prefs = updateComfort(current, how);
  await savePreferences(db, prefs);
  await recordFeedback(db, { date, occasion: null, kind: how, item_ids: [], features: null });
  return prefs.comfort_offset_c;
}
