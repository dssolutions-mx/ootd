// Pure, deterministic wardrobe rules. No I/O: callers pass in items, outfits and settings.
import { CATEGORIES, WEEKDAYS } from '../types.ts';
import { emptyOverride, normalizeOverride, overrideActive } from './override.ts';
import type {
  Candidate,
  Category,
  DateString,
  Item,
  MomentOverride,
  OccasionDef,
  Outfit,
  Rejection,
  Report,
  Season,
  Settings,
  TodayPlan,
  Weather,
  Weekday,
} from '../types.ts';

const WEAR_PENALTY = 5; // score lost per wear inside neglect_window_days
const NEVER_WORN_BONUS = 30; // never worn scores neglect_window_days + 30
const YESTERDAY_PENALTY = 1000; // only used when every candidate in a slot was worn yesterday
const DAY_MS = 86_400_000;

// Date math on UTC midnights so DST shifts in the local timezone never change a day count.
const utcMs = (date: DateString) => Date.parse(`${date}T00:00:00Z`);

export function todayIn(timezone?: string, now: Date = new Date()): DateString {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function addDays(date: DateString, n: number): DateString {
  return new Date(utcMs(date) + n * DAY_MS).toISOString().slice(0, 10);
}

/** b − a in whole days. */
export function daysBetween(a: DateString, b: DateString): number {
  return Math.round((utcMs(b) - utcMs(a)) / DAY_MS);
}

export function weekdayOf(date: DateString): Weekday {
  return WEEKDAYS[(new Date(utcMs(date)).getUTCDay() + 6) % 7]!;
}

const SEASONS_FROM_DECEMBER: Season[] = ['winter', 'spring', 'summer', 'fall'];

/** Meteorological seasons (Dec–Feb winter, ...), flipped south of the equator. */
export function seasonFor(date: DateString, latitude: number | null): Season {
  const quarter = Math.floor((Number(date.slice(5, 7)) % 12) / 3);
  return SEASONS_FROM_DECEMBER[latitude !== null && latitude < 0 ? (quarter + 2) % 4 : quarter]!;
}

/** A day's moments from any stored shape (a legacy single string is one moment): trimmed, lowercased, deduped. */
export function normalizeMoments(value: unknown): string[] {
  const names = [value].flat().filter((m): m is string => typeof m === 'string');
  return [...new Set(names.map((m) => m.trim().toLowerCase()).filter(Boolean))];
}

/** The usual day's moments in order, from the routine. Never empty: 'casual' guards against a routine saved without every weekday. */
export function momentsFor(date: DateString, settings: Settings): string[] {
  const moments = normalizeMoments(settings.routine[weekdayOf(date)]);
  return moments.length > 0 ? moments : ['casual'];
}

/** One occasion: the override, else the routine's first moment. */
export function occasionFor(date: DateString, settings: Settings, override?: string): string {
  return override?.trim().toLowerCase() || momentsFor(date, settings)[0]!;
}

/** The occasion's settings (range and flags); unknown occasions fall back to 'casual'. */
export function occasionDef(occasion: string, settings: Settings): OccasionDef {
  const { occasions } = settings;
  // hasOwn, not `in`/[]: an occasion like "constructor" must not hit Object.prototype.
  return (Object.hasOwn(occasions, occasion) ? occasions[occasion] : occasions.casual) ?? { min: 1, max: 5 };
}

export function formalityFor(occasion: string, settings: Settings): { min: number; max: number } {
  const { min, max } = occasionDef(occasion, settings);
  return { min, max };
}

export function washLimitFor(subcategory: string, category: Category, settings: Settings): number | null {
  const defaults = settings.wash_defaults;
  const sub = subcategory.trim().toLowerCase();
  // hasOwn so an explicit null ("never wash") wins over the category fallback.
  if (Object.hasOwn(defaults, sub)) return defaults[sub] ?? null;
  if (Object.hasOwn(defaults, category)) return defaults[category] ?? null;
  return null;
}

export function isDirty(item: Item): boolean {
  return item.wears_before_wash !== null && item.wears_since_wash >= item.wears_before_wash;
}

/** Dirty as of the start of `date`: wearing a piece again later the same day is the same wear. */
const dirtyToday = (item: Item, wornToday: Set<number>) =>
  isDirty(wornToday.has(item.id) ? { ...item, wears_since_wash: item.wears_since_wash - 1 } : item);

type Felt = { evening?: boolean; comfortOffsetC?: number };

/** The temperature a moment is dressed for: the high, or with `evening` the mean of the low and the high, minus `comfortOffsetC` (positive = runs cold). */
const feltTemp = (weather: Weather, opts: Felt) =>
  (opts.evening ? (weather.temp_min_c + weather.temp_max_c) / 2 : weather.temp_max_c) - (opts.comfortOffsetC ?? 0);

/** The warmth band for a moment, judged on its felt temperature (see feltTemp). */
export function warmthFor(
  weather: Weather | null,
  settings: Settings,
  opts: Felt = {},
): { warmth: [number, number]; need_outerwear: boolean } {
  if (!weather) return { warmth: [1, 5], need_outerwear: false };
  const temp = feltTemp(weather, opts);
  const bands = settings.warmth_bands.toSorted((a, b) => a.max_temp_c - b.max_temp_c);
  const band = bands.find((b) => b.max_temp_c >= temp) ?? bands.at(-1);
  const rainy = weather.precipitation_probability >= settings.rain_outerwear_threshold;
  return { warmth: band?.warmth ?? [1, 5], need_outerwear: (band?.outerwear ?? false) || rainy };
}

/**
 * Last wear (on or before `date`) and the distinct days worn within the last `windowDays` days, i.e.
 * worn_on in (date − windowDays, date]. Outfits after `date` are ignored; two outfits on one day are one wear.
 */
function wearStats(outfits: Outfit[], date: DateString, windowDays: number) {
  const windowStart = addDays(date, -windowDays);
  const last = new Map<number, DateString>();
  const days = new Map<number, Set<DateString>>();
  for (const o of outfits) {
    if (o.worn_on > date) continue;
    for (const id of o.item_ids) {
      if ((last.get(id) ?? '') < o.worn_on) last.set(id, o.worn_on);
      if (o.worn_on > windowStart) days.set(id, (days.get(id) ?? new Set()).add(o.worn_on));
    }
  }
  return { last, count: new Map([...days].map(([id, d]) => [id, d.size])) };
}

/** Order among equal scores: hashed `date:id` so the same day stays put and the next day surfaces other pieces. */
function tieBreak(date: DateString, id: number): number {
  const key = `${date}:${id}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const byNumber = (a: number, b: number) => a - b;
const byNewest = (a: Outfit, b: Outfit) => b.worn_on.localeCompare(a.worn_on) || b.id - a.id;
const idKey = (ids: number[]) => ids.toSorted(byNumber).join(',');

const HOT_DAY_C = 24;
const COLD_DAY_C = 12;

/**
 * Candidates for one moment of `date`. Optional, for a day with several moments:
 * - `exclude`: pieces worn or planned earlier today that this moment can't reuse (shoes and accessories are exempt);
 * - `carry`: pieces of the previous moment's outfit, kept in their slot despite yesterday's rule when they still fit;
 * - `evening` and `comfortOffsetC`: passed to warmthFor.
 */
export function planToday(
  items: Item[],
  outfits: Outfit[],
  rejections: Rejection[],
  ctx: {
    date: DateString;
    occasion: string;
    weather: Weather | null;
    settings: Settings;
    exclude?: number[];
    carry?: number[];
    evening?: boolean;
    comfortOffsetC?: number;
    /** This moment of this day only. Null fields keep the occasion and the forecast. */
    override?: MomentOverride | null;
  },
): TodayPlan {
  const { date, occasion, settings } = ctx;
  const override = normalizeOverride(ctx.override);
  const baseFormality = formalityFor(occasion, settings);
  const formality = {
    min: override.formality_min ?? baseFormality.min,
    max: override.formality_max ?? baseFormality.max,
  };
  if (formality.min > formality.max) [formality.min, formality.max] = [formality.max, formality.min];
  // A typed temperature replaces the high and the low, so an evening moment doesn't average it away.
  // Comfort still shifts it. Rain replaces the forecast's chance. The returned weather stays the forecast.
  const weather = ctx.weather;
  const dressWeather: Weather | null =
    weather && (override.temp_c != null || override.rain != null)
      ? {
          ...weather,
          ...(override.temp_c != null ? { temp_max_c: override.temp_c, temp_min_c: override.temp_c } : {}),
          ...(override.rain != null ? { precipitation_probability: override.rain } : {}),
        }
      : !weather && override.temp_c != null
        ? {
            date,
            temp_max_c: override.temp_c,
            temp_min_c: override.temp_c,
            precipitation_probability: override.rain ?? 0,
            weather_code: 0,
            summary: 'set for this moment',
          }
        : weather;
  let { warmth, need_outerwear } = warmthFor(dressWeather, settings, ctx);
  if (!dressWeather && override.rain != null && override.rain >= settings.rain_outerwear_threshold) need_outerwear = true;
  // The calendar season, unless the felt temperature (the same one the warmth uses) says otherwise: a 30°C
  // December day is summer for clothes, a 5°C May morning is winter. In between, the calendar decides.
  const calendar = seasonFor(date, settings.city?.latitude ?? null);
  const temp = dressWeather && feltTemp(dressWeather, ctx);
  const season: Season = temp === null ? calendar : temp >= HOT_DAY_C ? 'summer' : temp < COLD_DAY_C ? 'winter' : calendar;
  const neglect = settings.neglect_window_days;
  // Rotation as of the start of the day: what an earlier moment today put on doesn't make it less due now.
  const { last, count } = wearStats(outfits.filter((o) => o.worn_on < date), date, neglect);
  const yesterday = addDays(date, -1);
  const wornYesterday = new Set(outfits.filter((o) => o.worn_on === yesterday).flatMap((o) => o.item_ids));
  const wornToday = new Set(outfits.filter((o) => o.worn_on === date).flatMap((o) => o.item_ids));
  const exclude = new Set(ctx.exclude);
  const carry = new Set(ctx.carry);
  const rejectedToday = new Set(
    rejections.filter((r) => r.item_b === null && r.rejected_on === date).map((r) => r.item_a),
  );
  const exempt = (c: Category) => c === 'shoes' || c === 'accessory';
  const sportswear = occasionDef(occasion, settings).active ?? false;

  // Checked in this order; an item is counted under the first rule it fails.
  const rules: [keyof TodayPlan['excluded'], (i: Item) => boolean][] = [
    ['dirty', (i) => dirtyToday(i, wornToday)],
    ['season', (i) => i.seasons.length > 0 && !i.seasons.includes(season)],
    ['rejected_today', (i) => rejectedToday.has(i.id)],
    [
      'warmth',
      (i) => {
        // Outerwear may run one warmer (it comes off); shoes need the floor (no sandals in the cold) with +1 on top;
        // accessories only get a ceiling (no wool scarf in the heat, but a watch is fine any day).
        if (i.category === 'accessory') return i.warmth > warmth[1] + 1;
        const over = i.category === 'outerwear' || i.category === 'shoes' ? 1 : 0;
        return i.warmth < warmth[0] || i.warmth > warmth[1] + over;
      },
    ],
    [
      'formality',
      (i) => {
        // Shoes and accessories may be one step off, except shoes for sportswear: no leather sneakers at the gym.
        const slack = exempt(i.category) && !(sportswear && i.category === 'shoes') ? 1 : 0;
        return i.formality < formality.min - slack || i.formality > formality.max + slack;
      },
    ],
  ];

  const excluded = { dirty: 0, season: 0, warmth: 0, formality: 0, rejected_today: 0 };
  const slots = Object.fromEntries(CATEGORIES.map((c) => [c, [] as Candidate[]])) as Record<Category, Candidate[]>;
  for (const item of items) {
    if (item.status !== 'active' || (exclude.has(item.id) && !exempt(item.category))) continue;
    const failed = rules.find(([, fails]) => fails(item));
    if (failed) {
      excluded[failed[0]]++;
      continue;
    }
    const lastWorn = last.get(item.id);
    const days = lastWorn === undefined ? null : daysBetween(lastWorn, date);
    const wears = count.get(item.id) ?? 0;
    // Days are capped just below the never-worn score so never-worn items always rank first.
    const neverWorn = neglect + NEVER_WORN_BONUS;
    const score = days === null ? neverWorn : Math.min(days, neverWorn - 1) - WEAR_PENALTY * wears;
    slots[item.category].push({
      id: item.id,
      name: item.name,
      subcategory: item.subcategory,
      colors: item.colors,
      pattern: item.pattern,
      formality: item.formality,
      warmth: item.warmth,
      palette: item.palette,
      days_since_worn: wornToday.has(item.id) ? 0 : days, // what the owner sees; the score stays as of the start of the day
      wears_in_window: wears,
      score,
    });
  }

  for (const c of CATEGORIES) {
    const fresh = slots[c].filter((x) => !wornYesterday.has(x.id) || carry.has(x.id));
    // Yesterday's items only drop out if something else can fill the slot.
    const kept = fresh.length > 0 ? fresh : slots[c].map((x) => ({ ...x, score: x.score - YESTERDAY_PENALTY }));
    // Every eligible piece stays in the pick list. The composer's search cap lives in compose.ts.
    slots[c] = kept.sort((a, b) => b.score - a.score || tieBreak(date, a.id) - tieBreak(date, b.id) || a.id - b.id);
  }

  const newest = outfits.toSorted(byNewest);
  const repeatStart = addDays(date, -settings.repeat_window_days);
  const active = new Set(items.filter((i) => i.status === 'active').map((i) => i.id));
  const liked = new Map<string, number[]>();
  for (const o of newest) {
    if (!o.liked || o.item_ids.length === 0 || !o.item_ids.every((id) => active.has(id))) continue;
    const key = idKey(o.item_ids);
    if (!liked.has(key)) liked.set(key, o.item_ids.toSorted(byNumber));
  }
  const pairs = new Map<string, [number, number]>();
  for (const r of rejections) {
    if (r.item_b === null) continue;
    const pair: [number, number] = [Math.min(r.item_a, r.item_b), Math.max(r.item_a, r.item_b)];
    pairs.set(pair.join(','), pair);
  }

  return {
    date,
    weekday: weekdayOf(date),
    occasion,
    formality,
    warmth,
    weather,
    override: overrideActive(override) ? override : emptyOverride(),
    need_outerwear,
    slots,
    recent_outfits: newest
      .filter((o) => o.worn_on >= repeatStart && o.worn_on < date)
      .map((o) => ({ worn_on: o.worn_on, item_ids: o.item_ids })),
    liked_outfits: [...liked.values()],
    avoid_pairs: [...pairs.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    excluded,
    suggestions: [], // filled by composeOutfits (src/core/compose.ts)
  };
}

export function validateWear(
  ids: number[],
  items: Item[],
  outfits: Outfit[],
  date: DateString,
  settings: Settings,
): { errors: string[]; warnings: string[] } {
  if (ids.length === 0) return { errors: ['No item ids given.'], warnings: [] };
  const byId = new Map(items.map((i) => [i.id, i]));
  const errors: string[] = [];
  for (const id of new Set(ids.filter((id, n) => ids.indexOf(id) !== n))) errors.push(`Item ${id} is listed more than once.`);
  for (const id of new Set(ids)) {
    const item = byId.get(id);
    if (!item) errors.push(`Unknown item id ${id}.`);
    else if (item.status === 'retired') errors.push(`Item ${id} (${item.name}) is retired.`);
  }
  if (errors.length > 0) return { errors, warnings: [] };

  const worn = ids.map((id) => byId.get(id)!);
  const wornToday = new Set(outfits.filter((o) => o.worn_on === date).flatMap((o) => o.item_ids));
  const warnings: string[] = [];
  for (const i of worn) {
    if (dirtyToday(i, wornToday)) warnings.push(`${i.name} is due for a wash (${i.wears_since_wash}/${i.wears_before_wash} wears).`);
  }
  const key = idKey(ids);
  const repeatStart = addDays(date, -settings.repeat_window_days);
  const repeat = outfits
    // Earlier days only: the same set again later today is "keep it on" (office → dinner), not a repeat.
    .filter((o) => o.worn_on >= repeatStart && o.worn_on < date && idKey(o.item_ids) === key)
    .toSorted(byNewest)[0];
  if (repeat) {
    const d = daysBetween(repeat.worn_on, date);
    warnings.push(`Same outfit as on ${repeat.worn_on} (${d === 1 ? 'yesterday' : `${d} days ago`}).`);
  }
  const has = (c: Category) => worn.some((i) => i.category === c);
  if (!(has('top') && has('bottom')) && !has('one_piece')) warnings.push('No top and bottom, or one-piece, in this outfit.');
  return { errors, warnings };
}

export function buildReport(
  items: Item[],
  outfits: Outfit[],
  date: DateString,
  settings: Settings,
  windowDays: number = settings.neglect_window_days,
): Report {
  const active = items.filter((i) => i.status === 'active').toSorted((a, b) => a.id - b.id);
  const { last } = wearStats(outfits, date, windowDays);
  const { count: monthWears } = wearStats(outfits, date, 30);
  const windowStart = addDays(date, -windowDays);
  const unworn = active
    .filter((i) => (last.get(i.id) ?? '') <= windowStart)
    .map((i) => ({ id: i.id, name: i.name, last_worn_on: last.get(i.id) ?? null }))
    .sort((a, b) => (a.last_worn_on ?? '').localeCompare(b.last_worn_on ?? '') || a.id - b.id);
  const neverWorn = active.filter((i) => !last.has(i.id)).map((i) => ({ id: i.id, name: i.name }));
  const mostWorn = active
    .filter((i) => monthWears.has(i.id))
    .map((i) => ({ id: i.id, name: i.name, wears: monthWears.get(i.id)! }))
    .sort((a, b) => b.wears - a.wears || a.id - b.id)
    .slice(0, 5);
  const waiting = active.filter(isDirty).map((i) => ({ id: i.id, name: i.name }));
  return {
    date,
    window_days: windowDays,
    totals: {
      active: active.length,
      worn_in_window: active.length - unworn.length,
      never_worn: neverWorn.length,
      waiting_for_wash: waiting.length,
    },
    unworn_in_window: unworn,
    never_worn: neverWorn,
    most_worn: mostWorn,
    waiting_for_wash: waiting,
  };
}
