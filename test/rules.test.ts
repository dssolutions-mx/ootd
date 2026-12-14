import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES } from '../src/types.ts';
import type { Item, NewItem, Outfit, Rejection, Settings, Weather } from '../src/types.ts';
import { DEFAULT_SETTINGS, SAMPLE_ITEMS } from '../src/core/defaults.ts';
import {
  addDays,
  buildReport,
  daysBetween,
  formalityFor,
  isDirty,
  occasionFor,
  planToday,
  seasonFor,
  todayIn,
  validateWear,
  warmthFor,
  washLimitFor,
  weekdayOf,
} from '../src/core/rules.ts';

// ---- fixtures ----

const DATE = '2026-12-10'; // a Thursday, northern winter
const S: Settings = DEFAULT_SETTINGS;

function item(id: number, over: Partial<Item> = {}): Item {
  return {
    id,
    name: `item ${id}`,
    category: 'top',
    subcategory: 't-shirt',
    colors: ['white'],
    palette: [],
    pattern: 'solid',
    formality: 3,
    warmth: 2,
    seasons: [],
    wears_before_wash: 3,
    wears_since_wash: 0,
    status: 'active',
    photo_pathname: null,
    notes: null,
    created_at: '2026-01-01T00:00:00Z',
    last_worn_on: null,
    wear_count: 0,
    ...over,
  };
}

let outfitId = 0;
function outfit(worn_on: string, item_ids: number[], liked = false): Outfit {
  return { id: ++outfitId, worn_on, occasion: 'office', weather: null, liked, item_ids, created_at: `${worn_on}T08:00:00Z` };
}

function reject(item_a: number, item_b: number | null, rejected_on = DATE): Rejection {
  return { id: item_a * 1000 + (item_b ?? 0), item_a, item_b, rejected_on };
}

function weather(temp_max_c: number, precipitation_probability = 0, date = DATE): Weather {
  return { date, temp_max_c, temp_min_c: temp_max_c - 8, precipitation_probability, weather_code: 0, summary: 'clear' };
}

function plan(items: Item[], o: { outfits?: Outfit[]; rejections?: Rejection[]; date?: string; occasion?: string; weather?: Weather | null; settings?: Settings } = {}) {
  return planToday(items, o.outfits ?? [], o.rejections ?? [], {
    date: o.date ?? DATE,
    occasion: o.occasion ?? 'office',
    weather: o.weather === undefined ? weather(20) : o.weather,
    settings: o.settings ?? S,
  });
}

const ids = (cands: { id: number }[]) => cands.map((c) => c.id);

// ---- dates ----

test('todayIn returns the calendar date in the given timezone', () => {
  const now = new Date('2026-03-08T07:30:00Z');
  assert.equal(todayIn('America/Los_Angeles', now), '2026-03-07');
  assert.equal(todayIn('Asia/Tokyo', now), '2026-03-08');
  assert.equal(todayIn('Pacific/Kiritimati', new Date('2026-12-10T12:00:00Z')), '2026-12-11');
  assert.equal(todayIn('UTC', new Date('2026-12-31T23:59:59Z')), '2026-12-31');
  assert.equal(todayIn(undefined, now), todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, now));
  assert.match(todayIn(), /^\d{4}-\d{2}-\d{2}$/);
});

test('addDays and daysBetween handle month, year and leap boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays(DATE, 0), DATE);
  assert.equal(daysBetween('2026-01-01', '2027-01-01'), 365);
  assert.equal(daysBetween('2028-01-01', '2029-01-01'), 366);
  assert.equal(daysBetween('2026-12-10', '2026-12-01'), -9);
});

test('date math is DST-safe whatever the process timezone', () => {
  const saved = process.env.TZ;
  try {
    for (const tz of ['America/New_York', 'Europe/London', 'Australia/Sydney']) {
      process.env.TZ = tz;
      assert.equal(addDays('2026-03-07', 1), '2026-03-08'); // US spring forward
      assert.equal(addDays('2026-03-08', 1), '2026-03-09');
      assert.equal(addDays('2026-03-29', 1), '2026-03-30'); // EU spring forward
      assert.equal(addDays('2026-11-01', 1), '2026-11-02'); // US fall back
      assert.equal(addDays('2026-10-04', -1), '2026-10-03'); // AU spring forward
      assert.equal(daysBetween('2026-03-01', '2026-04-01'), 31);
      assert.equal(daysBetween('2026-10-01', '2026-11-30'), 60);
      assert.equal(weekdayOf('2026-03-08'), 'sun');
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});

test('weekdayOf', () => {
  assert.equal(weekdayOf('2026-12-07'), 'mon');
  assert.equal(weekdayOf(DATE), 'thu');
  assert.equal(weekdayOf('2026-12-12'), 'sat');
  assert.equal(weekdayOf('2026-12-13'), 'sun');
});

test('seasonFor uses meteorological seasons and flips south of the equator', () => {
  const north: [string, string][] = [
    ['2026-01-15', 'winter'], ['2026-02-28', 'winter'], ['2026-03-01', 'spring'], ['2026-05-31', 'spring'],
    ['2026-06-01', 'summer'], ['2026-08-31', 'summer'], ['2026-09-01', 'fall'], ['2026-11-30', 'fall'],
    ['2026-12-01', 'winter'],
  ];
  for (const [d, s] of north) {
    assert.equal(seasonFor(d, 40), s, d);
    assert.equal(seasonFor(d, null), s, `${d} null latitude`);
    assert.equal(seasonFor(d, 0), s, `${d} equator`);
  }
  assert.equal(seasonFor('2026-01-15', -34), 'summer');
  assert.equal(seasonFor('2026-04-15', -34), 'fall');
  assert.equal(seasonFor('2026-07-15', -34), 'winter');
  assert.equal(seasonFor('2026-10-15', -34), 'spring');
});

// ---- occasion, formality, wash, warmth ----

test('occasionFor: override (trimmed, lowercased) wins, else routine', () => {
  assert.equal(occasionFor(DATE, S), 'office');
  assert.equal(occasionFor('2026-12-12', S), 'casual');
  assert.equal(occasionFor('2026-12-13', S), 'relaxed');
  assert.equal(occasionFor(DATE, S, '  Dinner '), 'dinner');
  assert.equal(occasionFor(DATE, S, '   '), 'office');
  const partial = { ...S, routine: { ...S.routine, thu: [] } };
  assert.equal(occasionFor(DATE, partial), 'casual');
  assert.equal(occasionFor(DATE, { ...S, routine: { ...S.routine, thu: ['Gym', 'office'] } }), 'gym', 'the first moment');
});

test('formalityFor falls back to casual for unknown occasions', () => {
  assert.deepEqual(formalityFor('office', S), { min: 3, max: 4 });
  assert.deepEqual(formalityFor('dinner', S), { min: 3, max: 4 }, 'just the range, not the flags');
  assert.deepEqual(formalityFor('site visit', S), S.occasions.casual);
  assert.deepEqual(formalityFor('constructor', S), S.occasions.casual);
  assert.deepEqual(formalityFor('anything', { ...S, occasions: {} }), { min: 1, max: 5 });
});

test('washLimitFor: subcategory, then category, explicit null counts', () => {
  assert.equal(washLimitFor('Jeans', 'bottom', S), 5);
  assert.equal(washLimitFor(' t-shirt ', 'top', S), 1);
  assert.equal(washLimitFor('cardigan', 'top', S), 1);
  assert.equal(washLimitFor('cargo pants', 'bottom', S), 3);
  assert.equal(washLimitFor('loafers', 'shoes', S), null);
  assert.equal(washLimitFor('belt', 'accessory', S), null);
  const custom = { ...S, wash_defaults: { ...S.wash_defaults, 'rain jacket': null } };
  assert.equal(washLimitFor('Rain Jacket', 'outerwear', custom), null); // not the outerwear 15
  assert.equal(washLimitFor('toString', 'top', S), 1);
  assert.equal(washLimitFor('thing', 'top', { ...S, wash_defaults: {} }), null);
});

test('isDirty', () => {
  assert.equal(isDirty(item(1, { wears_before_wash: null, wears_since_wash: 99 })), false);
  assert.equal(isDirty(item(1, { wears_before_wash: 3, wears_since_wash: 2 })), false);
  assert.equal(isDirty(item(1, { wears_before_wash: 3, wears_since_wash: 3 })), true);
  assert.equal(isDirty(item(1, { wears_before_wash: 1, wears_since_wash: 4 })), true);
});

test('warmthFor picks the first band at or above the high', () => {
  assert.deepEqual(warmthFor(null, S), { warmth: [1, 5], need_outerwear: false });
  assert.deepEqual(warmthFor(weather(-10), S), { warmth: [2, 5], need_outerwear: true });
  assert.deepEqual(warmthFor(weather(5), S), { warmth: [2, 5], need_outerwear: true });
  assert.deepEqual(warmthFor(weather(5.5), S), { warmth: [2, 4], need_outerwear: true });
  assert.deepEqual(warmthFor(weather(20), S), { warmth: [1, 3], need_outerwear: false });
  assert.deepEqual(warmthFor(weather(35), S), { warmth: [1, 2], need_outerwear: false });
  assert.deepEqual(warmthFor(weather(150), S), { warmth: [1, 2], need_outerwear: false });
  const shuffled = { ...S, warmth_bands: S.warmth_bands.toReversed() };
  assert.deepEqual(warmthFor(weather(20), shuffled), { warmth: [1, 3], need_outerwear: false });
});

test('warmthFor: rain at or above the threshold forces outerwear', () => {
  assert.equal(warmthFor(weather(26, 59), S).need_outerwear, false);
  assert.equal(warmthFor(weather(26, 60), S).need_outerwear, true);
  assert.deepEqual(warmthFor(weather(26, 90), S).warmth, [1, 2]);
});

// ---- planToday ----

test('planToday: every slot present; fitting outerwear is offered even when optional', () => {
  const p = plan([item(1, { category: 'outerwear', warmth: 2 })], { weather: weather(20) });
  assert.deepEqual(Object.keys(p.slots).sort(), [...CATEGORIES].sort());
  for (const c of CATEGORIES) assert.deepEqual(p.slots[c].map((x) => x.id), c === 'outerwear' ? [1] : []);
  assert.equal(p.need_outerwear, false); // offered (a blazer, a light jacket) but not required
  assert.deepEqual(p.excluded, { dirty: 0, season: 0, warmth: 0, formality: 0, rejected_today: 0 });
});

test('planToday echoes the context', () => {
  const w = weather(3);
  const p = plan([], { occasion: 'dinner', weather: w });
  assert.equal(p.date, DATE);
  assert.equal(p.weekday, 'thu');
  assert.equal(p.occasion, 'dinner');
  assert.deepEqual(p.formality, { min: 3, max: 4 });
  assert.deepEqual(p.warmth, [2, 5]);
  assert.equal(p.weather, w);
  assert.equal(p.need_outerwear, true);
});

test('planToday filters and counts each exclusion once, by the first rule', () => {
  const items = [
    item(1), // ok
    item(2, { status: 'retired' }), // silently left out
    item(3, { wears_since_wash: 3 }), // dirty
    item(4, { wears_since_wash: 3, seasons: ['summer'] }), // dirty first, not season
    item(5, { seasons: ['summer'] }), // season: a mild 20°C December day is still winter
    item(6, { seasons: ['winter', 'fall'] }), // ok
    item(7), // rejected today
    item(8), // rejected another day: ok
    item(9, { warmth: 5 }), // warmth
    item(10, { warmth: 5, formality: 1 }), // warmth first, not formality
    item(11, { formality: 1 }), // formality
    item(12, { formality: 5 }), // formality
  ];
  const p = plan(items, {
    weather: weather(20),
    rejections: [reject(7, null), reject(8, null, '2026-12-09'), reject(1, 6)],
  });
  assert.deepEqual(ids(p.slots.top).sort((a, b) => a - b), [1, 6, 8]);
  assert.deepEqual(p.excluded, { dirty: 2, season: 1, rejected_today: 1, warmth: 2, formality: 2 });
});

test('planToday: a clearly hot or cold forecast overrides the calendar season', () => {
  const items = [item(1, { seasons: ['summer'] }), item(2, { seasons: ['winter'] }), item(3)];
  const noForecast = plan(items, { weather: null }); // December, northern hemisphere
  assert.deepEqual(ids(noForecast.slots.top).sort((a, b) => a - b), [2, 3]);
  assert.equal(noForecast.excluded.season, 1);
  // A hot December day (it happens): the summer piece is back.
  const hot = plan([item(1, { seasons: ['summer'], warmth: 1 }), item(2, { seasons: ['winter'], warmth: 4 })], { weather: weather(30) });
  assert.deepEqual(ids(hot.slots.top), [1]);
  // Mild December (15°C): still winter, so summer shorts stay out.
  const mild = plan([item(3, { category: 'bottom', seasons: ['summer'], warmth: 1 }), item(4, { category: 'bottom', warmth: 2 })], { weather: weather(15) });
  assert.deepEqual(ids(mild.slots.bottom), [4]);
  // A cold May morning (8°C, northern spring) is winter for clothes.
  const coldMay = plan([item(5, { seasons: ['winter'], warmth: 3 }), item(6, { seasons: ['spring', 'summer'], warmth: 3 })], { date: '2026-05-10', weather: weather(8) });
  assert.deepEqual(ids(coldMay.slots.top), [5]);
});

test('planToday: southern hemisphere flips seasons', () => {
  const items = [item(1, { seasons: ['summer'] }), item(2, { seasons: ['winter'] })];
  const south = { ...S, city: { name: 'Sydney', latitude: -33.87, longitude: 151.21, timezone: 'Australia/Sydney' } };
  assert.deepEqual(ids(plan(items, { weather: null }).slots.top), [2]);
  assert.deepEqual(ids(plan(items, { weather: null, settings: south }).slots.top), [1]);
});

test('planToday: shoes and accessories get warmth and ±1 formality slack', () => {
  const items = [
    item(1, { category: 'shoes', warmth: 5, formality: 2 }), // winter boots on a 35°C day: out
    item(2, { category: 'shoes', formality: 5 }),
    item(3, { category: 'shoes', formality: 1 }), // 2 below office min
    item(4, { category: 'accessory', warmth: 1, formality: 5 }),
    item(5, { category: 'accessory', formality: 6 }),
    item(6, { category: 'top', formality: 2, warmth: 1 }), // tops get no slack
  ];
  const p = plan(items, { weather: weather(35) });
  assert.deepEqual(ids(p.slots.shoes).sort(), [2]);
  assert.deepEqual(ids(p.slots.accessory), [4]); // a light accessory is fine any day
  assert.deepEqual(p.slots.top, []);
  assert.equal(p.excluded.formality, 3);
  assert.equal(p.excluded.warmth, 1);
  // Cold day: sandals (warmth 1) are out, a wool scarf (warmth 4) is in.
  const cold = plan([item(7, { category: 'shoes', warmth: 1, formality: 3 }), item(8, { category: 'accessory', warmth: 4, formality: 3 })], { weather: weather(0) });
  assert.deepEqual(cold.slots.shoes, []);
  assert.deepEqual(ids(cold.slots.accessory), [8]);
});

test('planToday: outerwear offered when cold, fits the band with +1 on top', () => {
  // 10°C → band [2,4] with outerwear, so outerwear may go up to 5.
  const items = [
    item(1, { category: 'outerwear', warmth: 5 }),
    item(2, { category: 'outerwear', warmth: 4 }),
    item(3, { category: 'outerwear', warmth: 1 }),
    item(4, { category: 'top', warmth: 5 }), // tops get no +1
  ];
  const p = plan(items, { weather: weather(10) });
  assert.equal(p.need_outerwear, true);
  assert.deepEqual(ids(p.slots.outerwear).sort(), [1, 2]);
  assert.deepEqual(p.slots.top, []);
  assert.equal(p.excluded.warmth, 2);

  const mild = plan([item(1, { category: 'outerwear', warmth: 4 }), item(2, { category: 'outerwear', warmth: 5 })], {
    weather: weather(15), // band [1,3] → outerwear up to 4
  });
  assert.deepEqual(ids(mild.slots.outerwear), [1]);
});

test('planToday: rain forces outerwear on a warm day', () => {
  const items = [item(1, { category: 'outerwear', warmth: 2 }), item(2, { category: 'outerwear', warmth: 4 })];
  const dry = plan(items, { weather: weather(26, 10) });
  assert.equal(dry.need_outerwear, false);
  assert.deepEqual(ids(dry.slots.outerwear), [1]); // optional light layer still listed
  const wet = plan(items, { weather: weather(26, 80) });
  assert.equal(wet.need_outerwear, true);
  assert.deepEqual(ids(wet.slots.outerwear), [1]); // band [1,2] → up to 3
});

test('planToday: no weather means any warmth, outerwear optional', () => {
  const items = [item(1, { warmth: 1 }), item(2, { warmth: 5 }), item(3, { category: 'outerwear' })];
  const p = plan(items, { weather: null });
  assert.deepEqual(ids(p.slots.top).sort((a, b) => a - b), [1, 2]);
  assert.equal(p.need_outerwear, false);
  assert.deepEqual(ids(p.slots.outerwear), [3]);
});

test('planToday: unknown occasion uses the casual range', () => {
  const items = [item(1, { formality: 2 }), item(2, { formality: 4 })];
  assert.deepEqual(ids(plan(items, { occasion: 'karaoke' }).slots.top), [1]);
  assert.deepEqual(plan(items, { occasion: 'karaoke' }).formality, S.occasions.casual);
});

test('planToday: yesterday’s items drop out when the slot has alternatives', () => {
  const items = [item(1), item(2), item(3, { category: 'bottom' })];
  const p = plan(items, { outfits: [outfit('2026-12-09', [1, 3])] });
  assert.deepEqual(ids(p.slots.top), [2]);
  // The bottom slot would be emptied, so its only item stays, heavily penalized.
  assert.deepEqual(ids(p.slots.bottom), [3]);
  assert.equal(p.slots.bottom[0]!.days_since_worn, 1);
  assert.ok(p.slots.bottom[0]!.score < -500);
});

test('planToday: an earlier wear is not a yesterday wear', () => {
  const p = plan([item(1), item(2)], { outfits: [outfit('2026-12-08', [1])] });
  assert.deepEqual(ids(p.slots.top), [2, 1]);
});

test('planToday scores by neglect from the outfits log, never worn first', () => {
  const N = S.neglect_window_days;
  const items = [
    item(1), // never worn
    item(2, { last_worn_on: '2020-01-01', wear_count: 99 }), // worn 10 days ago once; item fields are ignored
    item(3), // worn 10 days ago and 3 more times in the window
    item(4), // worn 400 days ago
    item(5), // only worn after ctx.date: counts as never worn
    item(6), // worn 61 days ago (outside window) and 30 days ago
  ];
  const outfits = [
    outfit('2026-11-30', [2, 3]),
    outfit('2026-11-20', [3]),
    outfit('2026-11-01', [3]),
    outfit('2026-10-20', [3]),
    outfit('2025-11-05', [4]),
    outfit('2026-12-11', [5]),
    outfit('2026-10-10', [6]),
    outfit('2026-11-10', [6]),
  ];
  const top = plan(items, { outfits }).slots.top;
  const byId = new Map(top.map((c) => [c.id, c]));
  assert.deepEqual(byId.get(1), { ...byId.get(1)!, days_since_worn: null, wears_in_window: 0, score: N + 30 });
  assert.equal(byId.get(5)!.days_since_worn, null);
  assert.equal(byId.get(5)!.score, N + 30);
  assert.deepEqual([byId.get(2)!.days_since_worn, byId.get(2)!.wears_in_window, byId.get(2)!.score], [10, 1, 5]);
  assert.deepEqual([byId.get(3)!.days_since_worn, byId.get(3)!.wears_in_window, byId.get(3)!.score], [10, 4, -10]);
  assert.deepEqual([byId.get(4)!.days_since_worn, byId.get(4)!.wears_in_window, byId.get(4)!.score], [400, 0, N + 29]);
  assert.deepEqual([byId.get(6)!.days_since_worn, byId.get(6)!.wears_in_window, byId.get(6)!.score], [30, 1, 25]);
  // 1 and 5 share the never-worn score; everything else is strictly less overdue, in this order.
  assert.deepEqual(ids(top).slice(0, 2).sort((a, b) => a - b), [1, 5]);
  assert.deepEqual(ids(top).slice(2), [4, 6, 2, 3]);
});

test('planToday ordering follows score, then a date tie-break, whatever the input order', () => {
  const items = Array.from({ length: 8 }, (_, i) => item(i + 1));
  const outfits = [outfit('2026-12-01', [7, 8]), outfit('2026-11-01', [3])];
  const a = plan(items, { outfits });
  const b = plan(items.toReversed(), { outfits: outfits.toReversed() });
  assert.deepEqual(a, b);
  const order = ids(a.slots.top);
  const at = (id: number) => order.indexOf(id);
  // Never worn (1, 2, 4, 5, 6) outrank 3 (one wear, 39 days), which outranks 7 and 8 (worn 9 days ago).
  for (const id of [1, 2, 4, 5, 6]) assert.ok(at(id) < at(3), `${id} before 3`);
  assert.ok(at(3) < at(7) && at(3) < at(8));
});

test('planToday lists every eligible item, including a high id when more than 12 tie', () => {
  const items = [
    ...Array.from({ length: 20 }, (_, i) => item(i + 1)),
    item(76, { name: 'all saints quarter zip' }),
    item(77, { wears_since_wash: 3 }),
  ];
  const top = plan(items, { occasion: 'dinner' }).slots.top;
  assert.equal(top.length, 21);
  assert.ok(ids(top).includes(76), 'a high id is not cut off when every score ties');
  assert.ok(!ids(top).includes(77), 'dirty still stays out');
  assert.deepEqual([...ids(top)].sort((a, b) => a - b), [...Array.from({ length: 20 }, (_, i) => i + 1), 76]);
});

test('planToday tie order is stable for a date and changes across dates', () => {
  const items = Array.from({ length: 16 }, (_, i) => item(i + 1));
  const on = (date: string) => ids(plan(items, { date }).slots.top);
  const day = on(DATE);
  assert.deepEqual(day, on(DATE));
  assert.deepEqual(day, ids(plan(items.toReversed(), { date: DATE }).slots.top));
  assert.notDeepEqual(day, on('2026-12-11'));
  assert.notDeepEqual(day, items.map((i) => i.id), 'ties do not always fall out by ascending id');
});

test('planToday: recent outfits are [date − repeat_window_days, date)', () => {
  const outfits = [
    outfit(DATE, [1]),
    outfit('2026-12-09', [2]),
    outfit('2026-11-19', [3]), // exactly 21 days ago
    outfit('2026-11-18', [4]), // 22 days ago
  ];
  assert.deepEqual(plan([], { outfits }).recent_outfits, [
    { worn_on: '2026-12-09', item_ids: [2] },
    { worn_on: '2026-11-19', item_ids: [3] },
  ]);
});

test('planToday: liked outfits deduped, dropped if an item is retired', () => {
  const items = [item(1), item(2), item(3), item(4, { status: 'retired' })];
  const outfits = [
    outfit('2026-12-01', [2, 1], true),
    outfit('2026-11-01', [1, 2], true), // same set
    outfit('2026-10-01', [1, 4], true), // has a retired item
    outfit('2026-09-01', [3, 99], true), // has an unknown item
    outfit('2026-08-01', [2, 3], false),
    outfit('2026-07-01', [3, 1], true),
  ];
  assert.deepEqual(plan(items, { outfits }).liked_outfits, [[1, 2], [1, 3]]);
});

test('planToday: avoid pairs normalized and deduped, single rejections ignored', () => {
  const rejections = [reject(5, 2), reject(2, 5, '2026-11-01'), reject(1, 9), reject(3, null)];
  assert.deepEqual(plan([], { rejections }).avoid_pairs, [[1, 9], [2, 5]]);
});

test('sample wardrobe covers every routine occasion across the warmth bands', () => {
  const items: Item[] = SAMPLE_ITEMS.map((n: NewItem, i) =>
    item(i + 1, {
      ...n,
      pattern: n.pattern ?? 'solid',
      seasons: n.seasons ?? [],
      notes: n.notes ?? null,
      wears_before_wash: n.wears_before_wash !== undefined ? n.wears_before_wash : washLimitFor(n.subcategory, n.category, S),
    }),
  );
  const days: [string, number][] = [
    ['2027-01-15', 0],
    ['2027-01-15', 10],
    ['2027-04-15', 15],
    ['2027-04-15', 20],
    ['2027-07-15', 26],
    ['2027-07-15', 34],
  ];
  for (const [date, temp] of days) {
    for (const occasion of new Set([...Object.values(S.routine).flat(), 'gym', 'dinner', 'party'])) {
      for (const rain of [0, 80]) {
        const p = plan(items, { date, occasion, weather: weather(temp, rain, date) });
        const label = `${occasion} ${date} ${temp}°C rain ${rain}%`;
        assert.ok((p.slots.top.length > 0 && p.slots.bottom.length > 0) || p.slots.one_piece.length > 0, label);
        assert.ok(p.slots.shoes.length > 0, label);
        if (p.need_outerwear) assert.ok(p.slots.outerwear.length > 0, label);
      }
    }
  }
});

test('defaults are well formed', () => {
  assert.ok(S.occasions.casual);
  const maxes = S.warmth_bands.map((b) => b.max_temp_c);
  assert.deepEqual(maxes, maxes.toSorted((a, b) => a - b));
  for (const c of CATEGORIES) assert.ok(Object.hasOwn(S.wash_defaults, c), c);
  for (const n of SAMPLE_ITEMS) {
    assert.ok(n.formality >= 1 && n.formality <= 5 && n.warmth >= 1 && n.warmth <= 5, n.name);
    assert.equal(n.subcategory, n.subcategory.toLowerCase());
  }
  assert.deepEqual(new Set(SAMPLE_ITEMS.map((n) => n.category)), new Set(CATEGORIES));
});

// ---- validateWear ----

test('validateWear errors: empty, duplicates, unknown, retired', () => {
  const items = [item(1), item(2, { status: 'retired', name: 'old jeans' })];
  assert.deepEqual(validateWear([], items, [], DATE, S).errors, ['No item ids given.']);
  const r = validateWear([1, 1, 1, 7, 2], items, [], DATE, S);
  assert.deepEqual(r.errors, ['Item 1 is listed more than once.', 'Unknown item id 7.', 'Item 2 (old jeans) is retired.']);
  assert.deepEqual(r.warnings, []);
});

test('validateWear warns about dirty items, repeats and incomplete outfits', () => {
  const items = [
    item(1, { name: 'navy oxford shirt', wears_since_wash: 1, wears_before_wash: 1 }),
    item(2, { category: 'bottom', name: 'grey chinos' }),
    item(3, { category: 'one_piece', name: 'black dress' }),
    item(4, { category: 'shoes', name: 'loafers', wears_before_wash: null, wears_since_wash: 50 }),
  ];
  const outfits = [outfit('2026-12-03', [4, 2, 1]), outfit('2026-11-01', [3, 4])];

  const r = validateWear([1, 2, 4], items, outfits, DATE, S);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, [
    'navy oxford shirt is due for a wash (1/1 wears).',
    'Same outfit as on 2026-12-03 (7 days ago).',
  ]);

  // Outside the repeat window: no warning. One-piece alone is a complete outfit.
  assert.deepEqual(validateWear([3, 4], items, outfits, DATE, S).warnings, []);
  // Not the same set: a subset is fine.
  assert.ok(!validateWear([2, 4], items, outfits, DATE, S).warnings.some((w) => w.startsWith('Same outfit')));
  assert.deepEqual(validateWear([2, 4], items, outfits, DATE, S).warnings, ['No top and bottom, or one-piece, in this outfit.']);
  // Logged twice on the same day.
  assert.ok(
    !validateWear([2, 1, 4], items, outfits, '2026-12-03', S).warnings.some((w) => w.startsWith('Same outfit')),
    'the same set later the same day is keeping it on (office → dinner), not a repeat',
  );
  // Exactly at the edge of the window.
  assert.ok(validateWear([1, 2, 4], items, outfits, '2026-12-24', S).warnings.includes('Same outfit as on 2026-12-03 (21 days ago).'));
  assert.ok(!validateWear([1, 2, 4], items, outfits, '2026-12-25', S).warnings.some((w) => w.startsWith('Same outfit')));
});

// ---- buildReport ----

test('buildReport derives everything from the outfits log', () => {
  const items = [
    item(1, { name: 'a' }), // worn often, recently
    item(2, { name: 'b', last_worn_on: DATE }), // last worn 70 days ago (item field ignored)
    item(3, { name: 'c' }), // never worn
    item(4, { name: 'd', status: 'retired' }), // ignored
    item(5, { name: 'e', wears_since_wash: 3 }), // dirty, worn 40 days ago
    item(6, { name: 'f' }), // worn exactly 60 days ago → unworn in a 60-day window
    item(7, { name: 'g' }), item(8, { name: 'h' }), item(9, { name: 'i' }), item(10, { name: 'j' }),
    item(11, { name: 'k' }), // only worn after the report date
  ];
  const outfits = [
    outfit('2026-12-09', [1, 7, 8]),
    outfit('2026-12-05', [1, 7, 9]),
    outfit('2026-12-01', [1, 10, 4]),
    outfit('2026-11-25', [8, 9]),
    outfit('2026-11-10', [9, 10]), // exactly 30 days ago: outside the 30-day count
    outfit('2026-10-31', [5]),
    outfit('2026-10-11', [6]),
    outfit('2026-10-01', [2]),
    outfit('2026-12-20', [11, 1]),
  ];
  const r = buildReport(items, outfits, DATE, S);
  assert.equal(r.date, DATE);
  assert.equal(r.window_days, 60);
  assert.deepEqual(r.totals, { active: 10, worn_in_window: 6, never_worn: 2, waiting_for_wash: 1 });
  assert.deepEqual(r.unworn_in_window, [
    { id: 3, name: 'c', last_worn_on: null },
    { id: 11, name: 'k', last_worn_on: null },
    { id: 2, name: 'b', last_worn_on: '2026-10-01' },
    { id: 6, name: 'f', last_worn_on: '2026-10-11' },
  ]);
  assert.deepEqual(r.never_worn, [{ id: 3, name: 'c' }, { id: 11, name: 'k' }]);
  assert.deepEqual(r.most_worn, [
    { id: 1, name: 'a', wears: 3 },
    { id: 7, name: 'g', wears: 2 },
    { id: 8, name: 'h', wears: 2 },
    { id: 9, name: 'i', wears: 2 },
    { id: 10, name: 'j', wears: 1 },
  ]);
  assert.deepEqual(r.waiting_for_wash, [{ id: 5, name: 'e' }]);

  const short = buildReport(items, outfits, DATE, S, 30);
  assert.equal(short.window_days, 30);
  assert.deepEqual(ids(short.unworn_in_window), [3, 11, 2, 6, 5]);
});

test('buildReport on an empty closet', () => {
  assert.deepEqual(buildReport([], [], DATE, S), {
    date: DATE,
    window_days: 60,
    totals: { active: 0, worn_in_window: 0, never_worn: 0, waiting_for_wash: 0 },
    unworn_in_window: [],
    never_worn: [],
    most_worn: [],
    waiting_for_wash: [],
  });
});
