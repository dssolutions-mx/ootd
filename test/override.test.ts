import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES } from '../src/types.ts';
import type { Candidate, Category, Item, Settings, TodayPlan } from '../src/types.ts';
import { composeOutfits } from '../src/core/compose.ts';
import { swatchFromName } from '../src/core/color.ts';
import { openMemoryDb } from '../src/adapters/db.ts';
import { DEFAULT_SETTINGS } from '../src/core/defaults.ts';
import { emptyOverride, normalizeOverride, parseFormalityRange, parseMood } from '../src/core/override.ts';
import * as repo from '../src/core/repo.ts';
import { planToday } from '../src/core/rules.ts';
import { migrate } from '../src/core/schema.ts';
import { buildDay } from '../src/core/today.ts';

const DATE = '2026-12-10';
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

const weather = (temp: number, rain = 0) => ({
  date: DATE,
  temp_max_c: temp,
  temp_min_c: temp - 6,
  precipitation_probability: rain,
  weather_code: 0,
  summary: 'clear',
});

const ids = (xs: { id: number }[]) => xs.map((x) => x.id);

test('normalizeOverride clamps and drops an unknown mood', () => {
  assert.deepEqual(normalizeOverride({ formality_min: 5, formality_max: 2, temp_c: 80, rain: -4, mood: 'loud' as never }), {
    formality_min: 2,
    formality_max: 5,
    temp_c: 50,
    rain: 0,
    mood: null,
  });
  assert.deepEqual(parseFormalityRange('4-3'), { min: 3, max: 4 });
  assert.equal(parseMood('Dark'), 'dark');
  assert.deepEqual(emptyOverride().mood, null);
});

test('planToday formality override replaces the occasion range for that call only', () => {
  const items = [item(1, { formality: 2 }), item(2, { formality: 4 })];
  const office = planToday(items, [], [], { date: DATE, occasion: 'office', weather: null, settings: S });
  assert.deepEqual(ids(office.slots.top), [2]);
  const relaxed = planToday(items, [], [], {
    date: DATE,
    occasion: 'office',
    weather: null,
    settings: S,
    override: { ...emptyOverride(), formality_min: 1, formality_max: 2 },
  });
  assert.deepEqual(ids(relaxed.slots.top), [1]);
  assert.deepEqual(relaxed.formality, { min: 1, max: 2 });
  assert.equal(relaxed.override?.formality_min, 1);
});

test('planToday temperature and rain overrides dress for the typed weather, not the forecast', () => {
  const items = [
    item(1, { warmth: 1, name: 'linen' }),
    item(2, { warmth: 5, name: 'coat', category: 'outerwear' }),
    item(3, { seasons: ['summer'], name: 'shorts' }),
  ];
  const mild = planToday(items, [], [], { date: DATE, occasion: 'casual', weather: weather(20, 0), settings: S });
  assert.equal(mild.need_outerwear, false);
  assert.ok(!ids(mild.slots.top).includes(3), 'December stays winter at 20°');
  const cold = planToday(items, [], [], {
    date: DATE,
    occasion: 'casual',
    weather: weather(20, 0),
    settings: S,
    override: { ...emptyOverride(), temp_c: 2, rain: 80 },
  });
  assert.equal(cold.need_outerwear, true);
  assert.deepEqual(ids(cold.slots.top), []);
  assert.ok(ids(cold.slots.outerwear).includes(2));
  assert.equal(cold.weather?.temp_max_c, 20, 'the forecast on the plan is unchanged');
  const hot = planToday(items, [], [], {
    date: DATE,
    occasion: 'casual',
    weather: null,
    settings: S,
    override: { ...emptyOverride(), temp_c: 30 },
  });
  assert.ok(ids(hot.slots.top).includes(3), 'a typed 30° is summer clothes');
  assert.ok(ids(hot.slots.top).includes(1));
  assert.ok(!ids(hot.slots.outerwear).includes(2));
});

test('a rain override with no forecast still calls for a coat', () => {
  const p = planToday([item(1, { category: 'outerwear', warmth: 3 })], [], [], {
    date: DATE,
    occasion: 'casual',
    weather: null,
    settings: S,
    override: { ...emptyOverride(), rain: 80 },
  });
  assert.equal(p.need_outerwear, true);
  assert.equal(p.warmth[0], 1, 'no temperature was set, so warmth stays open');
});

function plan(slots: Partial<Record<Category, Candidate[]>>, over: Partial<TodayPlan> = {}): TodayPlan {
  return {
    date: DATE,
    weekday: 'thu',
    occasion: 'casual',
    formality: { min: 1, max: 3 },
    warmth: [1, 3],
    weather: null,
    need_outerwear: false,
    slots: Object.fromEntries(CATEGORIES.map((c) => [c, slots[c] ?? []])) as Record<Category, Candidate[]>,
    recent_outfits: [],
    liked_outfits: [],
    avoid_pairs: [],
    excluded: { dirty: 0, season: 0, warmth: 0, formality: 0, rejected_today: 0 },
    suggestions: [],
    ...over,
  };
}

const swatch = (name: string) => swatchFromName(name)!;

test('a color mood reorders two close outfits and says so', () => {
  const piece = (id: number, name: string, color: string, subcategory: string) => ({
    id,
    name,
    subcategory,
    colors: [color],
    palette: [swatch(color)],
    pattern: 'solid' as const,
    formality: 2,
    warmth: 2,
    days_since_worn: 10,
    wears_in_window: 0,
    score: 10,
  });
  const slots = {
    top: [piece(1, 'charcoal shirt', 'charcoal', 'shirt'), piece(2, 'white shirt', 'white', 'shirt')],
    bottom: [piece(3, 'charcoal trousers', 'charcoal', 'trousers'), piece(5, 'white trousers', 'white', 'trousers')],
    shoes: [piece(4, 'black sneakers', 'black', 'sneakers'), piece(6, 'white sneakers', 'white', 'sneakers')],
  };
  const plain = composeOutfits(plan(slots), { count: 1 })[0]!;
  const darker = composeOutfits(plan(slots, { override: { ...emptyOverride(), mood: 'dark' } }), { count: 1 })[0]!;
  const brighter = composeOutfits(plan(slots, { override: { ...emptyOverride(), mood: 'bright' } }), { count: 1 })[0]!;
  assert.ok(darker.item_ids.includes(3) && !darker.item_ids.includes(5), JSON.stringify(darker.item_ids));
  assert.ok(brighter.item_ids.includes(5) && !brighter.item_ids.includes(3), JSON.stringify(brighter.item_ids));
  assert.ok(darker.why.some((w) => w.includes('dark')), darker.why.join(' | '));
  assert.notDeepEqual(darker.item_ids, brighter.item_ids);
  assert.ok(plain.score > 0);
});

test('moment overrides persist for that date and occasion only', async () => {
  const db = await openMemoryDb();
  await migrate(db);
  const shirt = await repo.insertItem(db, {
    name: 'navy shirt',
    category: 'top',
    subcategory: 'shirt',
    colors: ['navy'],
    formality: 3,
    warmth: 2,
    wears_before_wash: 2,
  });
  const tee = await repo.insertItem(db, {
    name: 'white tee',
    category: 'top',
    subcategory: 't-shirt',
    colors: ['white'],
    formality: 1,
    warmth: 1,
    wears_before_wash: 1,
  });
  const chinos = await repo.insertItem(db, {
    name: 'grey chinos',
    category: 'bottom',
    subcategory: 'chinos',
    colors: ['grey'],
    formality: 3,
    warmth: 2,
    wears_before_wash: 3,
  });
  const sneakers = await repo.insertItem(db, {
    name: 'white sneakers',
    category: 'shoes',
    subcategory: 'sneakers',
    colors: ['white'],
    formality: 2,
    warmth: 2,
    wears_before_wash: null,
  });
  await repo.setMomentOverride(db, DATE, 'office', { ...emptyOverride(), formality_min: 1, formality_max: 2, mood: 'bright' });
  const day = await buildDay(db, S, { date: DATE, occasions: ['office'] });
  const office = day.moments[0]!;
  assert.deepEqual(office.formality, { min: 1, max: 2 });
  assert.equal(office.override?.mood, 'bright');
  assert.ok(office.slots.top.some((c) => c.id === tee.id));
  assert.ok(!office.slots.top.some((c) => c.id === shirt.id));
  const next = await buildDay(db, S, { date: '2026-12-11', occasions: ['office'] });
  assert.equal(next.moments[0]!.override?.mood ?? null, null);
  assert.ok(next.moments[0]!.slots.top.some((c) => c.id === shirt.id));
  await repo.setMomentOverride(db, DATE, 'office', null);
  const cleared = await buildDay(db, S, { date: DATE, occasions: ['office'] });
  assert.deepEqual(cleared.moments[0]!.formality, { min: 3, max: 4 });
  assert.ok(chinos.id && sneakers.id);
  await db.close();
});
