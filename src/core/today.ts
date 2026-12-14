import { getWeather } from '../adapters/weather.ts';
import type { DateString, Db, DayPlan, MomentPlan, OutfitFeatures, Settings, TodayPlan } from '../types.ts';
import { composeOutfits } from './compose.ts';
import * as repo from './repo.ts';
import { momentsFor, normalizeMoments, occasionDef, occasionFor, planToday, weekdayOf } from './rules.ts';

/**
 * The whole day, moment by moment (gym, office, dinner): each with its own candidates, suggestions and
 * logged outfit. Moments come from `occasions`, else today's stored override, else the routine.
 * Between two standard moments the next one starts from the previous outfit (what was logged for it, else
 * its top suggestion); into or out of an active moment it's a full change. Sportswear doesn't mix with the rest
 * of the day: an active moment leaves out what any earlier moment wore (or plans to), and every moment leaves out
 * what an earlier active one did (shoes and accessories exempt). Shared by the CLI and the web app.
 */
export async function buildDay(
  db: Db,
  settings: Settings,
  opts: {
    date: DateString;
    occasions?: string[];
    bonus?: (occasion: string) => ((features: OutfitFeatures, itemIds: number[]) => number) | undefined;
    comfortOffsetC?: number;
  },
): Promise<DayPlan> {
  const { date } = opts;
  const [items, outfits, rejections, weather, stored, overrides] = await Promise.all([
    repo.listItems(db, { status: 'active' }),
    repo.listOutfits(db, { until: date }), // full history: "last worn" and liked outfits can be older than any window
    repo.listRejections(db),
    settings.city ? getWeather(settings.city, date) : null,
    opts.occasions ? null : repo.getDayPlan(db, date),
    repo.listMomentOverrides(db, date), // even a one-moment view: a logged outfit is learned against the same inputs
  ]);
  if (items.length === 0) throw new Error('your closet is empty: add clothes with ootd add, or try ootd init --sample');

  const routine = momentsFor(date, settings);
  const asked = normalizeMoments(opts.occasions ?? stored);
  const occasions = asked.length > 0 ? asked : routine;
  const category = new Map(items.map((i) => [i.id, i.category]));
  const today = outfits.filter((o) => o.worn_on === date); // newest first
  const outfitOf = (m: MomentPlan) => m.worn?.item_ids ?? m.suggestions[0]?.item_ids ?? [];

  const moments: MomentPlan[] = [];
  for (const occasion of occasions) {
    const { active = false, evening = false } = occasionDef(occasion, settings);
    const prev = moments.at(-1);
    const prevIds = prev ? outfitOf(prev) : [];
    const carry = prev && !prev.active && !active ? prevIds.filter((id) => category.has(id) && category.get(id) !== 'accessory') : [];
    const plan = planToday(items, outfits, rejections, {
      date,
      occasion,
      weather,
      settings,
      exclude: moments.filter((m) => active || m.active).flatMap(outfitOf),
      carry,
      evening,
      comfortOffsetC: opts.comfortOffsetC,
      override: overrides[occasion] ?? null,
    });
    plan.suggestions = composeOutfits(plan, {
      bonus: opts.bonus?.(occasion),
      carry: carry.length > 0 ? { item_ids: carry, from: prev!.occasion } : null,
    });
    moments.push({
      ...plan,
      worn: today.find((o) => o.occasion === occasion) ?? null,
      carry_from: plan.suggestions.some((s) => s.carried.length > 0) ? prev!.occasion : null,
      active,
      evening,
    });
  }

  return {
    date,
    weekday: weekdayOf(date),
    weather,
    occasions,
    custom: occasions.join() !== routine.join(),
    moments,
  };
}

/** One moment: the given occasion, else the routine's first. Everything needed to dress the owner on `date`. */
export async function buildToday(db: Db, settings: Settings, opts: { date: string; occasion?: string }): Promise<TodayPlan> {
  const day = await buildDay(db, settings, { date: opts.date, occasions: [occasionFor(opts.date, settings, opts.occasion)] });
  const { worn: _worn, carry_from: _from, active: _active, evening: _evening, ...plan } = day.moments[0]!;
  return plan;
}
