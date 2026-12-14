// Day plans: several moments a day (gym, office, dinner), carry-over, laundry and rotation by day.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openMemoryDb } from '../src/adapters/db.ts';
import { CATEGORIES } from '../src/types.ts';
import type { Candidate, Category, Db, Item, Outfit, Settings, Suggestion, TodayPlan, Weather } from '../src/types.ts';
import { composeOutfits, featuresOf } from '../src/core/compose.ts';
import { DEFAULT_SETTINGS, SAMPLE_ITEMS } from '../src/core/defaults.ts';
import * as repo from '../src/core/repo.ts';
import { emptyPreferences, preferenceBonus, updatePairwise } from '../src/core/learn.ts';
import { addDays, buildReport, momentsFor, occasionFor, planToday, warmthFor, washLimitFor } from '../src/core/rules.ts';
import { migrate } from '../src/core/schema.ts';
import { mergeSettings } from '../src/core/settings.ts';
import { buildDay, buildToday } from '../src/core/today.ts';
import { parseSettingValue } from '../src/core/validate.ts';

const DATE = '2026-12-10'; // a Thursday
const S: Settings = DEFAULT_SETTINGS;

function item(id: number, over: Partial<Item> = {}): Item {
  return {
    id, name: `item ${id}`, category: 'top', subcategory: 'shirt', colors: ['white'], palette: [], pattern: 'solid',
    formality: 3, warmth: 2, seasons: [], wears_before_wash: 3, wears_since_wash: 0, status: 'active',
    photo_pathname: null, notes: null, created_at: '2026-01-01T00:00:00Z', last_worn_on: null, wear_count: 0, ...over,
  };
}

let outfitId = 0;
const outfit = (worn_on: string, item_ids: number[], occasion = 'office'): Outfit =>
  ({ id: ++outfitId, worn_on, occasion, weather: null, liked: false, item_ids, created_at: `${worn_on}T08:00:00Z` });

const weather = (temp_max_c: number, temp_min_c = temp_max_c - 8): Weather =>
  ({ date: DATE, temp_max_c, temp_min_c, precipitation_probability: 0, weather_code: 0, summary: 'clear' });

function cand(id: number, name: string, over: Partial<Candidate> = {}): Candidate {
  return {
    id, name, subcategory: 'shirt', colors: [name.split(' ')[0]!], pattern: 'solid', formality: 3, warmth: 2,
    palette: [], days_since_worn: 10, wears_in_window: 1, score: 5, ...over,
  };
}

function plan(slots: Partial<Record<Category, Candidate[]>>, over: Partial<TodayPlan> = {}): TodayPlan {
  return {
    date: DATE, weekday: 'thu', occasion: 'dinner', formality: { min: 3, max: 4 }, warmth: [1, 3], weather: null,
    need_outerwear: false, slots: Object.fromEntries(CATEGORIES.map((c) => [c, slots[c] ?? []])) as Record<Category, Candidate[]>,
    recent_outfits: [], liked_outfits: [], avoid_pairs: [],
    excluded: { dirty: 0, season: 0, warmth: 0, formality: 0, rejected_today: 0 }, suggestions: [], ...over,
  };
}

const ids = (cs: { id: number }[]) => cs.map((c) => c.id);
const changes = (a: number[], b: number[]) => Math.max(a.filter((x) => !b.includes(x)).length, b.filter((x) => !a.includes(x)).length);

const sampleItems = (): Item[] =>
  SAMPLE_ITEMS.map((n, i) =>
    item(i + 1, {
      ...n, pattern: n.pattern ?? 'solid', seasons: n.seasons ?? [], notes: null,
      wears_before_wash: n.wears_before_wash !== undefined ? n.wears_before_wash : washLimitFor(n.subcategory, n.category, S),
    }),
  );

// ---- settings: routine moments and occasion flags ----

test('mergeSettings: a legacy one-occasion routine loads as a one-moment day; lists are lowercased and deduped', () => {
  const s = mergeSettings({ routine: { mon: 'Gym', tue: [' Office', 'office', 'DINNER', ''] } as never });
  assert.deepEqual(s.routine.mon, ['gym']);
  assert.deepEqual(s.routine.tue, ['office', 'dinner']);
  assert.deepEqual(s.routine.wed, ['office'], 'defaults fill the other days');
  assert.deepEqual(mergeSettings({}).routine, S.routine);
});

test('mergeSettings: occasions saved before the flags existed pick them up from the defaults', () => {
  const s = mergeSettings({ occasions: { gym: { min: 1, max: 3 }, dinner: { min: 3, max: 4 }, wedding: { min: 4, max: 5 } } });
  assert.deepEqual(s.occasions.gym, { min: 1, max: 3, active: true });
  assert.deepEqual(s.occasions.dinner, { min: 3, max: 4, evening: true });
  assert.deepEqual(s.occasions.wedding, { min: 4, max: 5 });
  assert.equal(mergeSettings({ occasions: { dinner: { min: 3, max: 4, evening: false } } }).occasions.dinner!.evening, false);
});

test('defaults: active and evening occasions', () => {
  for (const o of ['gym', 'run', 'training']) assert.equal(S.occasions[o]!.active, true, o);
  for (const o of ['dinner', 'date', 'party']) assert.equal(S.occasions[o]!.evening, true, o);
  assert.deepEqual(S.occasions.party, { min: 3, max: 4, evening: true });
  assert.deepEqual(S.routine.mon, ['office']);
  assert.deepEqual(S.routine.sat, ['casual']);
});

test('momentsFor and occasionFor read the routine’s moments', () => {
  const s = { ...S, routine: { ...S.routine, thu: ['gym', 'office', 'dinner'] } };
  assert.deepEqual(momentsFor(DATE, s), ['gym', 'office', 'dinner']);
  assert.equal(occasionFor(DATE, s), 'gym');
  assert.equal(occasionFor(DATE, s, ' Dinner '), 'dinner');
  assert.deepEqual(momentsFor(DATE, { ...S, routine: { ...S.routine, thu: [] } }), ['casual']);
  assert.deepEqual(momentsFor(DATE, { ...S, routine: { ...S.routine, thu: 'Office' as never } }), ['office'], 'tolerates a legacy string');
});

test('parseSettingValue routine: lists or one string, validated, merged by weekday', () => {
  assert.deepEqual(parseSettingValue('routine', { mon: ['Gym', 'office'], sat: 'Brunch' }, S), {
    ...S.routine, mon: ['gym', 'office'], sat: ['brunch'],
  });
  assert.throws(() => parseSettingValue('routine', { mon: 5 }, S), /routine.mon must be a non-empty string/);
  assert.throws(() => parseSettingValue('routine', { mon: ['gym', ' '] }, S), /routine.mon\[1\] must be a non-empty string/);
  assert.throws(() => parseSettingValue('routine', { mon: [] }, S), /at least one moment/);
  assert.throws(() => parseSettingValue('routine', { mon: ['a', 'b', 'c', 'd', 'e'] }, S), /more than 4 moments/);
  assert.throws(() => parseSettingValue('routine', { mon: ['gym', 'Gym'] }, S), /lists gym twice/);
  assert.throws(() => parseSettingValue('routine', { someday: 'gym' }, S), /routine day must be one of/);
  assert.throws(() => parseSettingValue('routine', ['gym'], S), /routine must be an object/);
});

test('parseSettingValue occasions: optional active/evening flags; a new range keeps the flags', () => {
  const out = parseSettingValue('occasions', { gym: { min: 1, max: 3 }, Brunch: { min: 2, max: 3, evening: false, active: false } }, S) as Settings['occasions'];
  assert.deepEqual(out.gym, { min: 1, max: 3, active: true });
  assert.deepEqual(out.brunch, { min: 2, max: 3, active: false, evening: false });
  assert.deepEqual(out.office, S.occasions.office);
  assert.deepEqual((parseSettingValue('occasions', { gym: { min: 1, max: 2, active: false } }, S) as Settings['occasions']).gym, { min: 1, max: 2, active: false });
  assert.throws(() => parseSettingValue('occasions', { x: { min: 1, max: 2, evening: 'yes' } }, S), /occasions.x.evening must be true or false/);
});

// ---- warmth: evening temperature and comfort ----

test('warmthFor: evening moments are judged on the mean of the low and the high', () => {
  const w = weather(20, 6); // high 20, evening 13
  assert.deepEqual(warmthFor(w, S), { warmth: [1, 3], need_outerwear: false });
  assert.deepEqual(warmthFor(w, S, { evening: true }), { warmth: [1, 3], need_outerwear: true });
  assert.deepEqual(warmthFor(weather(14, 0), S, { evening: true }), { warmth: [2, 4], need_outerwear: true }); // 7°C
  const p = planToday([], [], [], { date: DATE, occasion: 'dinner', weather: w, settings: S, evening: true });
  assert.equal(p.need_outerwear, true);
});

test('warmthFor: the comfort offset is subtracted before picking the band', () => {
  const w = weather(20);
  assert.deepEqual(warmthFor(w, S, { comfortOffsetC: 4 }), { warmth: [1, 3], need_outerwear: true }, 'runs cold: 20 feels like 16');
  assert.deepEqual(warmthFor(w, S, { comfortOffsetC: -4 }), { warmth: [1, 2], need_outerwear: false }, 'runs warm: 20 feels like 24');
  assert.deepEqual(warmthFor(weather(20, 6), S, { evening: true, comfortOffsetC: 2 }), { warmth: [2, 4], need_outerwear: true }, 'evening 13, minus 2 = 11');
  assert.deepEqual(warmthFor(w, S, {}), warmthFor(w, S));
  const p = planToday([], [], [], { date: DATE, occasion: 'office', weather: w, settings: S, comfortOffsetC: 4 });
  assert.equal(p.need_outerwear, true);
});

test('season: judged on the same felt temperature as the warmth (evening, comfort offset)', () => {
  const may = '2027-05-20'; // spring
  const w: Weather = { ...weather(25, 9), date: may }; // afternoon 25 (summer), evening 17 (spring)
  const items = [item(1, { seasons: ['summer'] }), item(2, { seasons: ['spring'] })];
  const tops = (over: { occasion: string; evening?: boolean; comfortOffsetC?: number }) =>
    ids(planToday(items, [], [], { date: may, weather: w, settings: S, ...over }).slots.top);
  assert.deepEqual(tops({ occasion: 'office' }), [1], 'a 25°C afternoon dresses for summer');
  assert.deepEqual(tops({ occasion: 'dinner', evening: true }), [2], 'a 17°C evening is still spring');
  assert.deepEqual(tops({ occasion: 'office', comfortOffsetC: 3 }), [2], 'runs cold: 25 feels like 22');
  const cold = { ...w, temp_max_c: 15, temp_min_c: 5 }; // evening 10: winter
  assert.deepEqual(ids(planToday([item(3, { seasons: ['winter'] })], [], [], { date: may, occasion: 'dinner', weather: cold, settings: S, evening: true }).slots.top), [3]);
});

test('sportswear: no ±1 formality allowance for shoes, so no leather sneakers at the gym', () => {
  const items = sampleItems();
  const shoes = (occasion: string) => planToday(items, [], [], { date: DATE, occasion, weather: null, settings: S }).slots.shoes.map((c) => c.name);
  assert.deepEqual(shoes('gym'), ['grey running shoes']);
  assert.ok(shoes('office').includes('white leather sneakers'), 'other moments keep the allowance');
});

// ---- rotation by day ----

test('rotation counts distinct days, not outfits', () => {
  const items = [item(1), item(2)];
  const outfits = [outfit('2026-12-05', [1], 'office'), outfit('2026-12-05', [1, 2], 'dinner'), outfit('2026-12-01', [1])];
  const top = planToday(items, outfits, [], { date: DATE, occasion: 'office', weather: null, settings: S }).slots.top;
  const one = top.find((c) => c.id === 1)!;
  assert.equal(one.wears_in_window, 2, 'two days, three outfits');
  assert.equal(one.days_since_worn, 5);
  const report = buildReport(items, outfits, DATE, S);
  assert.deepEqual(report.most_worn, [{ id: 1, name: 'item 1', wears: 2 }, { id: 2, name: 'item 2', wears: 1 }]);
});

test('an earlier moment today neither ages a piece nor makes it dirty for later moments', () => {
  // The shirt washes after every wear; the office outfit was logged this morning.
  const shirt = item(1, { wears_before_wash: 1, wears_since_wash: 1 });
  const other = item(2, { wears_before_wash: 1, wears_since_wash: 1 }); // dirty from yesterday
  const outfits = [outfit(DATE, [1], 'office'), outfit('2026-12-01', [1])];
  const p = planToday([shirt, other], outfits, [], { date: DATE, occasion: 'dinner', weather: null, settings: S });
  assert.deepEqual(ids(p.slots.top), [1]);
  assert.equal(p.slots.top[0]!.score, 9 - 5, 'rotation as of the start of the day: 9 days, one wear in the window');
  assert.equal(p.slots.top[0]!.days_since_worn, 0, 'but it was last worn today');
  assert.equal(p.excluded.dirty, 1);
});

// ---- moments: exclusion and carry-over ----

test('gym → office: pieces from the gym are excluded, shoes and accessories exempt', () => {
  const items = [
    item(1, { formality: 3 }), // the gym top (unlikely, but it would fit the office)
    item(2, { formality: 3 }),
    item(3, { category: 'shoes', formality: 3 }),
    item(4, { category: 'accessory', subcategory: 'watch', formality: 3 }),
  ];
  const p = planToday(items, [], [], { date: DATE, occasion: 'office', weather: null, settings: S, exclude: [1, 3, 4] });
  assert.deepEqual(ids(p.slots.top), [2]);
  assert.deepEqual(ids(p.slots.shoes), [3]);
  assert.deepEqual(ids(p.slots.accessory), [4]);
  assert.deepEqual(p.excluded, { dirty: 0, season: 0, warmth: 0, formality: 0, rejected_today: 0 });
});

test('planToday carry: a carried piece stays despite yesterday’s rule, but not past the hard rules', () => {
  const tops = Array.from({ length: 14 }, (_, i) => item(i + 1, { last_worn_on: null }));
  const outfits = [outfit('2026-12-09', [14]), outfit('2026-12-09', [13])];
  const dirty = item(20, { wears_since_wash: 3 });
  const p = planToday([...tops, dirty], outfits, [], { date: DATE, occasion: 'dinner', weather: null, settings: S, carry: [14, 20] });
  assert.equal(p.slots.top.length, 13, 'every clean top stays, including ones past the old cap of 12');
  assert.ok(ids(p.slots.top).includes(14), 'kept though worn yesterday');
  assert.ok(!ids(p.slots.top).includes(13));
  assert.ok(!ids(p.slots.top).includes(20), 'dirty stays out');
});

const navy = cand(1, 'navy oxford shirt', { score: 20 });
const white = cand(2, 'white shirt');
const grey = cand(3, 'grey chinos', { subcategory: 'chinos', score: 20 });
const charcoal = cand(4, 'charcoal trousers', { subcategory: 'trousers', formality: 4 });
const loafers = cand(5, 'brown loafers', { subcategory: 'loafers', formality: 4 });
const sneakers = cand(10, 'white sneakers', { subcategory: 'sneakers', formality: 2, score: 20 });
const blazer = cand(11, 'navy blazer', { subcategory: 'blazer', formality: 4 });
const dinnerSlots = { top: [navy, white], bottom: [grey, charcoal], shoes: [sneakers, loafers], outerwear: [blazer] };
const office = [1, 3, 10];

test('office → dinner: keep most pieces, change at most 2, list what was kept', () => {
  const out = composeOutfits(plan(dinnerSlots), { carry: { item_ids: office, from: 'office' } });
  assert.ok(out.length >= 2);
  for (const s of out) {
    assert.ok(changes(s.item_ids, office) <= 2, `${s.item_ids}`);
    assert.deepEqual(s.carried, s.item_ids.filter((id) => office.includes(id)));
    assert.ok(s.carried.length > 0);
    assert.match(s.why[0]!, /^keep/);
  }
  assert.deepEqual(out[0]!.item_ids, office, 'keep it on: it already fits');
  assert.equal(out[0]!.why[0], 'keep it on: everything from the office works');
  const swap = out.find((s) => s.item_ids.includes(5) && s.carried.includes(1) && s.carried.includes(3))!;
  assert.equal(swap.why[0], 'keeps the navy oxford shirt and grey chinos from the office; swaps in navy blazer and brown loafers');
  // Without carry: a full change, nothing carried.
  for (const s of composeOutfits(plan(dinnerSlots))) assert.deepEqual(s.carried, []);
});

test('office → dinner: a carried piece missing from today’s slots counts as a change', () => {
  // The sneakers are too casual for this dinner: the shoes must change, so at most one more change.
  const out = composeOutfits(plan({ ...dinnerSlots, shoes: [loafers] }), { carry: { item_ids: office, from: 'office' } });
  for (const s of out) assert.ok(changes(s.item_ids, office) <= 2 && s.item_ids.includes(5), `${s.item_ids}`);
  assert.ok(out.some((s) => s.carried.includes(1) && s.carried.includes(3)));
});

test('office → dinner: falls back to a full change when the dinner is much dressier', () => {
  const formal = plan(
    {
      top: [cand(20, 'white silk shirt', { formality: 4 })],
      bottom: [charcoal],
      shoes: [loafers],
      outerwear: [cand(21, 'black overcoat', { subcategory: 'coat', formality: 5, warmth: 4 })],
    },
    { formality: { min: 4, max: 5 }, need_outerwear: true },
  );
  // Only the loafers survive: keeping them still means 3 changes.
  const out = composeOutfits(formal, { carry: { item_ids: [1, 3, 5], from: 'office' } });
  assert.deepEqual(out.map((s) => s.item_ids), [[20, 4, 21, 5]]);
  assert.deepEqual(out[0]!.carried, []);
  assert.ok(!out[0]!.why.some((w) => w.startsWith('keep')));
});

test('carry respects avoid pairs and recent outfits', () => {
  const p = plan(dinnerSlots, { avoid_pairs: [[1, 10]], recent_outfits: [{ worn_on: '2026-12-01', item_ids: [1, 3, 5] }] });
  const out = composeOutfits(p, { carry: { item_ids: office } });
  assert.ok(out.length > 0);
  for (const s of out) {
    assert.ok(!(s.item_ids.includes(1) && s.item_ids.includes(10)));
    assert.notDeepEqual(s.item_ids.toSorted(), [1, 3, 5]);
    assert.match(s.why[0]!, /from earlier today/);
  }
});

// ---- the learned bonus and features ----

test('bonus reorders close calls but never brings back an outfit the rules removed', () => {
  const slots = { top: [cand(1, 'navy shirt'), cand(2, 'white shirt')], bottom: [cand(3, 'grey chinos', { subcategory: 'chinos' })], shoes: [loafers] };
  const base = composeOutfits(plan(slots));
  assert.equal(base.length, 1, 'the two outfits differ in one piece: diversity keeps one');
  const first = base[0]!.item_ids[0]!;
  const other = first === 1 ? 2 : 1;
  const favor = (id: number) => (_f: unknown, itemIds: number[]) => (itemIds.includes(id) ? 0.15 : 0);
  const flipped = composeOutfits(plan(slots), { bonus: favor(other) });
  assert.equal(flipped[0]!.item_ids[0], other);
  // Huge values are clamped: the score moves by at most 0.15.
  const capped = composeOutfits(plan(slots), { bonus: () => 99 })[0]!;
  assert.equal(capped.score, Number((base[0]!.score + 0.15).toFixed(3)));
  assert.equal(composeOutfits(plan(slots), { bonus: () => NaN })[0]!.score, base[0]!.score);
  // Hard rules: an avoided pair stays out whatever the bonus.
  const avoided = composeOutfits(plan(slots, { avoid_pairs: [[other, 3]] }), { bonus: favor(other) });
  for (const s of avoided) assert.ok(!s.item_ids.includes(other));
  // The bonus sees the same features the suggestion carries.
  const seen: string[] = [];
  const out = composeOutfits(plan(slots), { bonus: (f, itemIds) => (seen.push(JSON.stringify([itemIds, f])), 0) });
  assert.ok(seen.includes(JSON.stringify([out[0]!.item_ids, out[0]!.features])));
});

test('features match what was scored', () => {
  const items = sampleItems();
  const w = { ...weather(8, 1), precipitation_probability: 10 };
  const p = planToday(items, [], [], { date: DATE, occasion: 'office', weather: w, settings: S });
  const out = composeOutfits(p);
  assert.equal(out.length, 3);
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const s of out) {
    const { features: f } = s;
    assert.deepEqual([f.color, f.rotation, f.formality, f.pattern], [s.scores.color, s.scores.rotation, s.scores.formality, s.scores.pattern]);
    const core = s.item_ids.map((id) => byId.get(id)!).filter((i) => i.category !== 'accessory');
    assert.equal(f.formality_mean, Number((core.reduce((n, i) => n + i.formality, 0) / core.length).toFixed(3)));
    assert.equal(f.bold_patterns, core.filter((i) => ['stripe', 'check', 'print'].includes(i.pattern)).length);
    assert.deepEqual(f.families, f.families.toSorted());
    assert.ok(f.contrast >= 0 && f.contrast <= 1);
    assert.equal(f.neutral_only, f.accents === 0 && f.families.length > 0);
    assert.deepEqual(s.carried, []);
    // The same features for any set of ids: the suggestion with its belt, in any order.
    assert.deepEqual(featuresOf(p, s.item_ids.toReversed(), items), f);
  }
  const navyGrey = composeOutfits(plan({ top: [cand(1, 'navy shirt')], bottom: [cand(3, 'grey chinos', { subcategory: 'chinos' })] }))[0]!.features;
  assert.equal(navyGrey.neutral_only, true);
  assert.equal(navyGrey.accents, 0);
  assert.deepEqual(navyGrey.families, ['blue', 'neutral']);
  assert.equal(navyGrey.tonal, false);
  assert.ok(navyGrey.contrast > 0);
});

test('featuresOf: pieces the plan doesn’t offer count as least overdue', () => {
  const items = sampleItems();
  const p = planToday(items, [], [], { date: DATE, occasion: 'office', weather: weather(8, 1), settings: S });
  const offered = new Set(Object.values(p.slots).flat().map((c) => c.id));
  const hoodie = items.find((i) => i.name === 'olive hoodie')!; // too casual for the office
  assert.ok(!offered.has(hoodie.id));
  const shirt = items.find((i) => i.name === 'navy oxford shirt')!; // offered; nothing worn yet, so fully overdue
  assert.ok(offered.has(shirt.id));
  const f = featuresOf(p, [hoodie.id, shirt.id, 999], items);
  assert.equal(f.rotation, 0.5, '(0 + 1) / 2');
  assert.equal(f.formality_mean, 2);
  assert.deepEqual(f.families, ['blue', 'green']);
});

// ---- repo + buildDay against PGlite ----

let db: Db;
before(async () => {
  db = await openMemoryDb();
  await migrate(db);
});
after(() => db.close());
beforeEach(() => db.query('truncate items, outfits, outfit_items, rejections, settings, day_plans restart identity cascade'));

const addSample = async () => {
  for (const n of SAMPLE_ITEMS) await repo.insertItem(db, { ...n, wears_before_wash: washLimitFor(n.subcategory, n.category, S) });
  return repo.listItems(db);
};
const log = (worn_on: string, occasion: string, item_ids: number[]) =>
  repo.insertOutfit(db, { worn_on, occasion, weather: null, liked: false, item_ids });

test('day plans: get, set, replace, clear', async () => {
  assert.equal(await repo.getDayPlan(db, DATE), null);
  await repo.setDayPlan(db, DATE, ['office', 'dinner']);
  assert.deepEqual(await repo.getDayPlan(db, DATE), ['office', 'dinner']);
  await repo.setDayPlan(db, DATE, ['gym', 'office', 'dinner']);
  assert.deepEqual(await repo.getDayPlan(db, DATE), ['gym', 'office', 'dinner']);
  assert.equal(await repo.getDayPlan(db, '2026-12-11'), null);
  await repo.setDayPlan(db, DATE, null);
  assert.equal(await repo.getDayPlan(db, DATE), null);
});

test('laundry: a piece worn in two moments of one day is one wear, on insert and on delete', async () => {
  const shirt = await repo.insertItem(db, { name: 'shirt', category: 'top', subcategory: 'shirt', colors: ['navy'], formality: 3, warmth: 2, wears_before_wash: 3 });
  const chinos = await repo.insertItem(db, { name: 'chinos', category: 'bottom', subcategory: 'chinos', colors: ['grey'], formality: 3, warmth: 2, wears_before_wash: 3 });
  const blazer = await repo.insertItem(db, { name: 'blazer', category: 'outerwear', subcategory: 'blazer', colors: ['navy'], formality: 4, warmth: 2, wears_before_wash: 9 });
  const wears = async (id: number) => (await repo.getItem(db, id))!.wears_since_wash;

  const officeWear = await log(DATE, 'office', [shirt.id, chinos.id]);
  const dinner = await log(DATE, 'dinner', [shirt.id, chinos.id, blazer.id]);
  assert.deepEqual([await wears(shirt.id), await wears(chinos.id), await wears(blazer.id)], [1, 1, 1]);
  await log('2026-12-11', 'office', [shirt.id]);
  assert.equal(await wears(shirt.id), 2);
  const s = (await repo.getItem(db, shirt.id))!;
  assert.equal(s.wear_count, 2, 'wear_count counts days');
  assert.deepEqual(await repo.recentWears(db, shirt.id), ['2026-12-11', DATE]);

  await repo.deleteOutfit(db, dinner.id);
  assert.deepEqual([await wears(shirt.id), await wears(chinos.id), await wears(blazer.id)], [2, 1, 0], 'the office outfit still has them');
  await repo.deleteOutfit(db, officeWear.id);
  assert.deepEqual([await wears(shirt.id), await wears(chinos.id)], [1, 0]);

  // Washed between two moments: the second one is a new wear, and undoing it gives it back.
  await log(DATE, 'office', [chinos.id]);
  await repo.resetWash(db, [chinos.id]);
  await new Promise((r) => setTimeout(r, 5));
  const evening = await log(DATE, 'dinner', [chinos.id]);
  assert.equal(await wears(chinos.id), 1);
  await repo.deleteOutfit(db, evening.id);
  assert.equal(await wears(chinos.id), 0);
});

test('buildDay: stored moments, a logged first moment, carry-over and a full change', async () => {
  const items = await addSample();
  const id = (name: string) => items.find((i) => i.name === name)!.id;
  const gymOutfit = [id('olive hoodie'), id('dark wash jeans'), id('grey running shoes')];
  await repo.setDayPlan(db, DATE, ['gym', 'office', 'dinner']);
  const gym = await log(DATE, 'gym', gymOutfit);
  const asked: string[] = [];
  const day = await buildDay(db, S, { date: DATE, bonus: (o) => (asked.push(o), undefined) });

  assert.deepEqual(day.occasions, ['gym', 'office', 'dinner']);
  assert.equal(day.custom, true);
  assert.equal(day.weekday, 'thu');
  assert.equal(day.weather, null);
  assert.deepEqual(asked, ['gym', 'office', 'dinner']);
  const [g, o, d] = day.moments as [typeof day.moments[0], typeof day.moments[0], typeof day.moments[0]];
  assert.deepEqual([g.occasion, g.active, g.evening, g.carry_from], ['gym', true, false, null]);
  assert.equal(g.worn?.id, gym.id);

  // Office after the gym: a full change; nothing worn at the gym is offered except shoes.
  assert.deepEqual([o.occasion, o.active, o.carry_from, o.worn], ['office', false, null, null]);
  for (const c of [...o.slots.top, ...o.slots.bottom]) assert.ok(!gymOutfit.includes(c.id));
  assert.ok(o.suggestions.length > 0);
  for (const s of o.suggestions) assert.deepEqual(s.carried, []);

  // Dinner after the office: starts from the office's top suggestion (nothing logged for it).
  assert.deepEqual([d.occasion, d.evening, d.carry_from], ['dinner', true, 'office']);
  const officeTop = o.suggestions[0]!.item_ids.filter((x) => items.find((i) => i.id === x)!.category !== 'accessory');
  for (const s of d.suggestions) {
    assert.ok(s.carried.length > 0 && s.carried.every((x) => officeTop.includes(x)));
    assert.ok(changes(s.item_ids.filter((x) => !items.find((i) => i.id === x && i.category === 'accessory')), officeTop) <= 2);
  }

  // Log the office outfit: dinner now carries from what was worn.
  const worn = await log(DATE, 'office', o.suggestions[1]!.item_ids);
  const later = await buildDay(db, S, { date: DATE });
  assert.equal(later.moments[1]!.worn?.id, worn.id);
  const wornCore = worn.item_ids.filter((x) => items.find((i) => i.id === x)!.category !== 'accessory');
  assert.ok(later.moments[2]!.suggestions[0]!.carried.every((x) => wornCore.includes(x)));
  assert.ok(later.moments[2]!.suggestions[0]!.carried.length > 0);

  // Back to the routine.
  await repo.setDayPlan(db, DATE, null);
  const usual = await buildDay(db, S, { date: DATE });
  assert.deepEqual([usual.occasions, usual.custom, usual.moments.length], [['office'], false, 1]);
  assert.deepEqual((await buildDay(db, S, { date: DATE, occasions: ['Office', 'office'] })).occasions, ['office']);
});

const core = (items: Item[], ids: number[]) => ids.filter((x) => !['shoes', 'accessory'].includes(items.find((i) => i.id === x)!.category));
const offered = (m: { slots: Record<Category, Candidate[]> }) => Object.values(m.slots).flat().map((c) => c.id);

test('[office, gym, dinner]: the gym leaves out the office outfit, dinner leaves out the gym kit', async () => {
  const items = await addSample();
  await repo.setDayPlan(db, DATE, ['office', 'gym', 'dinner']);
  const first = await buildDay(db, S, { date: DATE });
  const office = await log(DATE, 'office', first.moments[0]!.suggestions[0]!.item_ids);
  const [, gym, dinner] = (await buildDay(db, S, { date: DATE })).moments;
  for (const x of core(items, office.item_ids)) assert.ok(!offered(gym!).includes(x), `office piece ${x} offered at the gym`);
  const kit = gym!.suggestions[0]!.item_ids; // planned, not logged yet
  assert.ok(core(items, kit).length > 0);
  for (const x of core(items, kit)) assert.ok(!offered(dinner!).includes(x), `gym piece ${x} offered at dinner`);
  // Logged, it's the logged kit that stays out.
  const worn = await log(DATE, 'gym', [items.find((i) => i.name === 'grey training tee')!.id, items.find((i) => i.name === 'charcoal joggers')!.id]);
  const after = (await buildDay(db, S, { date: DATE })).moments[2]!;
  for (const x of worn.item_ids) assert.ok(!offered(after).includes(x));
});

test('[gym, office, run]: the run leaves out what the gym and the office wore or plan to', async () => {
  const items = await addSample();
  await repo.setDayPlan(db, DATE, ['gym', 'office', 'run']);
  const [gym, office, run] = (await buildDay(db, S, { date: DATE })).moments;
  const earlier = [...core(items, gym!.suggestions[0]!.item_ids), ...core(items, office!.suggestions[0]!.item_ids)];
  assert.ok(earlier.length >= 4);
  for (const x of earlier) assert.ok(!offered(run!).includes(x), `${items.find((i) => i.id === x)!.name} offered for the run`);
  assert.ok(offered(run!).includes(items.find((i) => i.name === 'grey running shoes')!.id), 'shoes are exempt');
});

test('the overdue note counts outfits logged earlier today', async () => {
  const items = await addSample();
  await repo.setDayPlan(db, DATE, ['office', 'dinner']);
  const office = await log(DATE, 'office', (await buildDay(db, S, { date: DATE })).moments[0]!.suggestions[0]!.item_ids);
  const day = await buildDay(db, S, { date: DATE });
  const wornToday = office.item_ids.map((x) => items.find((i) => i.id === x)!.name);
  const notes = day.moments.flatMap((m) => m.suggestions.flatMap((s) => s.why));
  assert.ok(day.moments[1]!.suggestions.some((s) => s.carried.length > 0), 'dinner keeps pieces worn this morning');
  for (const n of notes) for (const name of wornToday) assert.ok(!n.startsWith(`${name}:`), `"${n}" about a piece worn today`);
});

test('exploration: with ~20 signals the top suggestion is the same on most days', () => {
  // A closet in use: every piece worn once, on different days, so rotation tells the outfits apart.
  const items = sampleItems();
  const history = items.map((i, k) => outfit(addDays(DATE, -2 - ((k * 7) % 29)), [i.id]));
  const p = planToday(items, history, [], { date: DATE, occasion: 'office', weather: { ...weather(8, 1), precipitation_probability: 10 }, settings: S });
  const pool = composeOutfits(p, { count: 10 });
  assert.ok(pool.length >= 8);
  // Owners who, shown two of these, take the one with fewer accent colors (a coin flip when equal), 20 times.
  const owner = (seed: number) => {
    let h = seed;
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32;
    let prefs = emptyPreferences();
    while (prefs.signals < 20) {
      const [a, b] = [pool[Math.floor(rnd() * pool.length)]!, pool[Math.floor(rnd() * pool.length)]!];
      if (a === b) continue;
      const aWins = a.features.accents !== b.features.accents ? a.features.accents < b.features.accents : rnd() < 0.5;
      prefs = aWins ? updatePairwise(prefs, a, b) : updatePairwise(prefs, b, a);
    }
    return prefs;
  };
  let same = 0;
  let total = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const prefs = owner(seed);
    const top = (opts: { seed?: string; explore?: boolean }) => composeOutfits(p, { bonus: preferenceBonus(prefs, opts) })[0]!.item_ids.join();
    const settled = top({ explore: false });
    for (let n = 0; n < 30; n++, total++) if (top({ seed: `${addDays(DATE, n)}:office` }) === settled) same++;
  }
  // Tempered draws keep it on ~2 days in 3 (untempered ones: about half); exploring the rest.
  assert.ok(same / total >= 0.6, `the top pick matched the settled one on ${same} of ${total} days`);
});

test('buildToday is a one-moment day shaped like a TodayPlan', async () => {
  await addSample();
  const plan = await buildToday(db, S, { date: DATE });
  assert.equal(plan.occasion, 'office');
  assert.ok(plan.suggestions.length > 0);
  for (const s of plan.suggestions) {
    assert.deepEqual(s.carried, []);
    assert.equal(typeof s.features.color, 'number');
  }
  for (const k of ['worn', 'carry_from', 'active', 'evening']) assert.ok(!(k in plan), k);
  assert.equal((await buildToday(db, S, { date: DATE, occasion: 'Dinner' })).occasion, 'dinner');
});

test('buildDay: an empty closet is a clear error', async () => {
  await assert.rejects(buildDay(db, S, { date: DATE }), /your closet is empty/);
  await assert.rejects(buildToday(db, S, { date: DATE }), /your closet is empty/);
});
