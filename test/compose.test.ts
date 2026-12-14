import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES } from '../src/types.ts';
import type { Candidate, Category, Item, Suggestion, TodayPlan } from '../src/types.ts';
import { MAX_CANDIDATES_PER_SLOT, composeOutfits } from '../src/core/compose.ts';
import { swatchFromName } from '../src/core/color.ts';
import { DEFAULT_SETTINGS, SAMPLE_ITEMS } from '../src/core/defaults.ts';
import { planToday } from '../src/core/rules.ts';

// ---- fixtures ----

function cand(id: number, name: string, over: Partial<Candidate> = {}): Candidate {
  return {
    id,
    name,
    subcategory: 'shirt',
    colors: [name.split(' ')[0]!],
    pattern: 'solid',
    formality: 3,
    warmth: 2,
    palette: [],
    days_since_worn: 10,
    wears_in_window: 1,
    score: 5,
    ...over,
  };
}

function plan(slots: Partial<Record<Category, Candidate[]>>, over: Partial<TodayPlan> = {}): TodayPlan {
  return {
    date: '2026-12-10',
    weekday: 'thu',
    occasion: 'office',
    formality: { min: 3, max: 4 },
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

const navyShirt = cand(1, 'navy oxford shirt');
const redShirt = cand(2, 'red shirt');
const greyChinos = cand(3, 'grey chinos', { subcategory: 'chinos' });
const greenChinos = cand(4, 'green chinos', { subcategory: 'chinos' });
const brownLoafers = cand(5, 'brown loafers', { subcategory: 'loafers', formality: 4 });
const blackBoots = cand(6, 'black boots', { subcategory: 'boots' });
const brownBelt = cand(7, 'brown belt', { subcategory: 'belt' });
const blackBelt = cand(8, 'black belt', { subcategory: 'belt' });
const watch = cand(9, 'silver watch', { subcategory: 'watch' });

const has = (s: Suggestion, ...ids: number[]) => ids.every((id) => s.item_ids.includes(id));

// ---- tests ----

test('navy + grey beats red + green', () => {
  const out = composeOutfits(plan({ top: [navyShirt, redShirt], bottom: [greyChinos, greenChinos], shoes: [brownLoafers] }));
  assert.ok(has(out[0]!, 1, 3, 5), JSON.stringify(out[0]));
  assert.ok(out[0]!.why[0]!.includes('navy + grey'), out[0]!.why.join(' | '));
  const redGreen = out.find((s) => has(s, 2, 4));
  if (redGreen) assert.ok(redGreen.scores.color < out[0]!.scores.color && redGreen.score < out[0]!.score);
  for (let i = 1; i < out.length; i++) assert.ok(out[i - 1]!.score >= out[i]!.score, 'sorted by score');
});

test('avoid_pairs are never combined', () => {
  const p = plan(
    { top: [navyShirt, redShirt], bottom: [greyChinos, greenChinos], shoes: [brownLoafers], accessory: [brownBelt] },
    { avoid_pairs: [[1, 3], [3, 7]] },
  );
  const out = composeOutfits(p);
  assert.ok(out.length > 0);
  for (const s of out) {
    assert.ok(!has(s, 1, 3), JSON.stringify(s.item_ids));
    assert.ok(!has(s, 3, 7), 'the belt is subject to avoid_pairs too');
  }
});

test('recent_outfits are never repeated (accessories in the log do not hide a repeat)', () => {
  const slots = { top: [navyShirt, redShirt], bottom: [greyChinos, greenChinos], shoes: [brownLoafers], accessory: [watch] };
  const out = composeOutfits(plan(slots, { recent_outfits: [{ worn_on: '2026-12-01', item_ids: [5, 9, 3, 1] }] }));
  assert.ok(out.length > 0);
  for (const s of out) assert.ok(!(has(s, 1, 3, 5) && s.item_ids.filter((id) => id !== 9).length === 3), JSON.stringify(s.item_ids));
});

test('outerwear: required when need_outerwear, absent on casual days', () => {
  const coat = cand(10, 'camel coat', { subcategory: 'coat', warmth: 5, formality: 4 });
  const slots = { top: [navyShirt, redShirt], bottom: [greyChinos], shoes: [brownLoafers], outerwear: [coat] };
  const cold = composeOutfits(plan(slots, { need_outerwear: true }));
  assert.ok(cold.length > 0);
  for (const s of cold) assert.ok(s.item_ids.includes(10));
  const casual = composeOutfits(plan(slots, { occasion: 'casual', formality: { min: 2, max: 3 } }));
  for (const s of casual) assert.ok(!s.item_ids.includes(10));
  // need_outerwear with an empty outerwear slot still dresses the owner.
  assert.ok(composeOutfits(plan({ ...slots, outerwear: [] }, { need_outerwear: true })).length > 0);
});

test('optional blazer on dressier days only when it raises the score', () => {
  const blazer = cand(11, 'navy blazer', { subcategory: 'blazer', formality: 4, days_since_worn: null, score: 90 });
  const slots = { top: [cand(12, 'white shirt')], bottom: [greyChinos], shoes: [brownLoafers], outerwear: [blazer] };
  const office = composeOutfits(plan(slots));
  assert.ok(has(office[0]!, 11), 'an overdue blazer that matches is worth adding');
  assert.deepEqual(office[0]!.item_ids, [12, 3, 11, 5], 'order: top, bottom, outerwear, shoes');
  // A blazer worn two days ago would drag the rotation down: left out.
  const worn = { ...blazer, days_since_worn: 2, score: 0 };
  assert.deepEqual(composeOutfits(plan({ ...slots, outerwear: [worn] }))[0]!.item_ids, [12, 3, 5]);
  // A puffer is not a "light layer": never added when not needed.
  const puffer = cand(13, 'black puffer', { subcategory: 'jacket', warmth: 5, formality: 2, score: 90 });
  for (const s of composeOutfits(plan({ ...slots, outerwear: [puffer] }))) assert.ok(!s.item_ids.includes(13));
});

test('one-piece outfits', () => {
  const dress = cand(20, 'black midi dress', { subcategory: 'dress', formality: 4 });
  const heels = cand(21, 'black heels', { subcategory: 'heels', formality: 4 });
  const out = composeOutfits(plan({ one_piece: [dress], shoes: [heels], accessory: [blackBelt] }));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0]!.item_ids, [20, 21], 'no belt without a belted bottom');
});

test('belt only with belted bottoms and matching leather', () => {
  const jeans = cand(30, 'dark jeans', { subcategory: 'jeans', colors: ['indigo'] });
  const top = cand(31, 'white t-shirt', { subcategory: 't-shirt' });
  const sneakers = cand(32, 'white sneakers', { subcategory: 'sneakers' });
  const skirt = cand(33, 'navy skirt', { subcategory: 'skirt' });
  const one = (slots: Partial<Record<Category, Candidate[]>>) => composeOutfits(plan(slots), { count: 1 })[0]!;

  assert.deepEqual(one({ top: [top], bottom: [jeans], shoes: [brownLoafers], accessory: [blackBelt, brownBelt, watch] }).item_ids, [31, 30, 5, 7]);
  assert.deepEqual(one({ top: [top], bottom: [jeans], shoes: [blackBoots], accessory: [brownBelt, blackBelt] }).item_ids, [31, 30, 6, 8]);
  assert.deepEqual(one({ top: [top], bottom: [jeans], shoes: [blackBoots], accessory: [brownBelt] }).item_ids, [31, 30, 6]);
  assert.deepEqual(one({ top: [top], bottom: [jeans], shoes: [sneakers], accessory: [brownBelt, blackBelt] }).item_ids, [31, 30, 32]);
  assert.deepEqual(one({ top: [top], bottom: [skirt], shoes: [brownLoafers], accessory: [brownBelt] }).item_ids, [31, 33, 5]);
  // Brown is not tan: different leather tones don't count as a match.
  const tanBelt = cand(34, 'tan belt', { subcategory: 'belt' });
  assert.deepEqual(one({ top: [top], bottom: [jeans], shoes: [brownLoafers], accessory: [tanBelt] }).item_ids, [31, 30, 5]);
});

test('diversity: each suggestion differs from every earlier one in at least 2 core pieces', () => {
  const tops = ['navy', 'white', 'grey', 'light blue'].map((c, i) => cand(40 + i, `${c} shirt`, { score: 10 + i }));
  const bottoms = ['grey', 'beige', 'navy'].map((c, i) => cand(50 + i, `${c} chinos`, { subcategory: 'chinos', score: 5 + i }));
  const shoes = [brownLoafers, cand(60, 'black loafers', { subcategory: 'loafers' })];
  const out = composeOutfits(plan({ top: tops, bottom: bottoms, shoes }), { count: 5 });
  assert.equal(out.length, 5);
  for (let i = 0; i < out.length; i++)
    for (let j = 0; j < i; j++) {
      const [a, b] = [out[i]!.item_ids, out[j]!.item_ids];
      assert.ok(a.filter((id) => !b.includes(id)).length >= 2, `${a} vs ${b}`);
    }
  assert.equal(composeOutfits(plan({ top: tops, bottom: bottoms, shoes }), { count: 2 }).length, 2);
  assert.deepEqual(composeOutfits(plan({ top: tops, bottom: bottoms, shoes }), { count: 0 }), []);
  // A tiny closet can't make 3 diverse outfits: fewer is better than near-duplicates.
  assert.equal(composeOutfits(plan({ top: [navyShirt], bottom: [greyChinos, greenChinos], shoes: [brownLoafers] })).length, 1);
});

test('at most one bold pattern is preferred; texture counts as solid', () => {
  const stripes = cand(70, 'blue striped shirt', { colors: ['light blue', 'white'], pattern: 'stripe' });
  // The check trousers are a bit more overdue, but two bold patterns lose to stripes + solid.
  const check = cand(71, 'grey check trousers', { subcategory: 'trousers', colors: ['grey'], pattern: 'check', score: 12 });
  const solid = cand(72, 'grey wool trousers', { subcategory: 'trousers', colors: ['grey'], score: 5 });
  const loafers = { ...brownLoafers, score: 30 };
  const out = composeOutfits(plan({ top: [stripes], bottom: [check, solid], shoes: [loafers] }), { count: 1 });
  assert.ok(has(out[0]!, 70, 72), JSON.stringify(out));
  const forced = composeOutfits(plan({ top: [stripes], bottom: [check], shoes: [loafers] }))[0]!;
  assert.equal(forced.scores.pattern, 0);
  const knit = cand(73, 'grey cable sweater', { pattern: 'texture' });
  assert.equal(composeOutfits(plan({ top: [knit], bottom: [check], shoes: [brownLoafers] }))[0]!.scores.pattern, 1);
});

test('empty slots → [] without throwing', () => {
  assert.deepEqual(composeOutfits(plan({})), []);
  assert.deepEqual(composeOutfits(plan({ shoes: [brownLoafers], outerwear: [cand(10, 'coat')] }, { need_outerwear: true })), []);
  assert.deepEqual(composeOutfits(plan({ top: [navyShirt], shoes: [brownLoafers] })), []);
  assert.deepEqual(composeOutfits(plan({ top: [navyShirt], bottom: [greyChinos] }, { avoid_pairs: [[1, 3]] })), []);
  // No shoes: still an outfit (the agent says what's missing).
  assert.deepEqual(composeOutfits(plan({ top: [navyShirt], bottom: [greyChinos] }))[0]!.item_ids, [1, 3]);
});

test('measured palettes win over names; unknown names and empty palettes are fine', () => {
  // Labeled "white" but measured as red: the measurement drives the color score.
  const mislabeled = cand(80, 'shirt', { colors: ['white'], palette: [swatchFromName('red')!] });
  const greenTrousers = cand(81, 'trousers', { subcategory: 'trousers', colors: ['green'] });
  const s = composeOutfits(plan({ top: [mislabeled], bottom: [greenTrousers] }))[0]!;
  assert.ok(s.scores.color < 0.5, `${s.scores.color}`);
  const odd = cand(82, 'mystery top', { colors: ['plaid-ish'] });
  assert.equal(composeOutfits(plan({ top: [odd], bottom: [greyChinos], shoes: [brownLoafers] })).length, 1);
});

test('why: color note, the most overdue piece, and fit', () => {
  const loafers = cand(5, 'brown loafers', { subcategory: 'loafers', formality: 4, days_since_worn: 37, score: 37 });
  const out = composeOutfits(plan({ top: [navyShirt], bottom: [greyChinos], shoes: [loafers] }));
  assert.deepEqual(out[0]!.why, ['navy + grey: a classic neutral base', 'brown loafers: unworn 5 weeks', 'sharp enough for the office']);
  const fresh = cand(3, 'grey chinos', { subcategory: 'chinos', days_since_worn: null, score: 90 });
  assert.equal(composeOutfits(plan({ top: [navyShirt], bottom: [fresh], shoes: [loafers] }))[0]!.why[1], 'grey chinos: never worn yet');
  const recent = composeOutfits(plan({ top: [navyShirt], bottom: [greyChinos], shoes: [brownLoafers] }))[0]!;
  assert.ok(recent.why.length >= 2 && recent.why.length <= 3);
  assert.ok(!recent.why.some((w) => w.includes('worn')), 'nothing overdue → no overdue note');
});

test('liked outfits get a small bonus', () => {
  const white = cand(90, 'white shirt');
  const slots = { top: [navyShirt, white], bottom: [greyChinos], shoes: [brownLoafers] };
  const base = composeOutfits(plan(slots), { count: 1 })[0]!;
  const other = base.item_ids.includes(1) ? 90 : 1;
  const liked = composeOutfits(plan(slots, { liked_outfits: [[3, 5, 9, other]] }), { count: 1 })[0]!;
  assert.ok(liked.item_ids.includes(other) || liked.score > base.score, JSON.stringify(liked));
  const s = composeOutfits(plan(slots, { liked_outfits: [[1, 3, 5]] })).find((x) => has(x, 1, 3, 5))!;
  assert.ok(s.why.includes('one of your favorites'));
});

test('deterministic', () => {
  const p = plan({ top: [navyShirt, redShirt], bottom: [greyChinos, greenChinos], shoes: [brownLoafers, blackBoots], accessory: [brownBelt, blackBelt] });
  assert.deepEqual(composeOutfits(p), composeOutfits(structuredClone(p)));
});

test('composeOutfits searches only the first candidates per slot, and still keeps a carried piece past that', () => {
  const tops = Array.from({ length: MAX_CANDIDATES_PER_SLOT + 2 }, (_, i) => cand(i + 1, `shirt ${i + 1}`, { score: 100 - i }));
  const past = MAX_CANDIDATES_PER_SLOT + 1;
  const carriedId = MAX_CANDIDATES_PER_SLOT + 2;
  const bottom = cand(100, 'grey chinos', { subcategory: 'chinos' });
  const shoes = cand(200, 'brown loafers', { subcategory: 'loafers' });
  const slots = { top: tops, bottom: [bottom], shoes: [shoes] };
  const used = new Set(composeOutfits(plan(slots), { count: 10 }).flatMap((s) => s.item_ids));
  assert.ok(used.has(1));
  assert.ok(!used.has(past));
  assert.ok(!used.has(carriedId));
  const withCarry = composeOutfits(plan(slots), { count: 10, carry: { item_ids: [carriedId, 100, 200], from: 'office' } });
  assert.ok(withCarry.some((s) => s.item_ids.includes(carriedId)), 'a carried piece stays in the search');
  assert.ok(!withCarry.some((s) => s.item_ids.includes(past)));
});

test('worst case 12 × 12 × 12 × 12 stays fast', () => {
  const colors = ['navy', 'white', 'grey', 'black', 'beige', 'olive', 'red', 'light blue', 'burgundy', 'camel', 'denim', 'green'];
  const slot = (base: number, sub: string, extra: Partial<Candidate> = {}) =>
    colors.map((c, i) => cand(base + i, `${c} ${sub}`, { subcategory: sub, score: (i * 7) % 13, pattern: i % 4 === 0 ? 'stripe' : 'solid', ...extra }));
  const p = plan(
    { top: slot(100, 'shirt'), bottom: slot(200, 'chinos'), shoes: slot(300, 'loafers'), outerwear: slot(400, 'jacket', { warmth: 3 }), accessory: slot(500, 'belt') },
    { need_outerwear: true },
  );
  const t = performance.now();
  const out = composeOutfits(p);
  const ms = performance.now() - t;
  assert.equal(out.length, 3);
  assert.ok(ms < 500, `${ms.toFixed(0)}ms`);
  for (const s of out) assert.ok(s.item_ids.some((id) => id >= 400 && id < 412), 'has outerwear');
});

test('end to end with the sample closet: complete, valid outfits for a cold office day', () => {
  const items: Item[] = SAMPLE_ITEMS.map((n, i) => ({
    id: i + 1,
    palette: [],
    pattern: 'solid',
    seasons: [],
    wears_before_wash: null,
    wears_since_wash: 0,
    status: 'active',
    photo_pathname: null,
    notes: null,
    created_at: '2026-01-01T00:00:00Z',
    last_worn_on: null,
    wear_count: 0,
    ...n,
  }));
  const weather = { date: '2026-12-10', temp_max_c: 8, temp_min_c: 1, precipitation_probability: 10, weather_code: 0, summary: 'clear' };
  const p = planToday(items, [], [], { date: '2026-12-10', occasion: 'office', weather, settings: DEFAULT_SETTINGS });
  const out = composeOutfits(p);
  assert.equal(out.length, 3);
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const s of out) {
    const cats = s.item_ids.map((id) => byId.get(id)!.category);
    assert.ok((cats.includes('top') && cats.includes('bottom')) || cats.includes('one_piece'), cats.join());
    assert.ok(cats.includes('shoes') && cats.includes('outerwear'), cats.join());
    assert.ok(s.score > 0 && s.score <= 1.05);
    assert.ok(s.why.length >= 2, s.why.join(' | '));
    for (const id of s.item_ids) assert.ok(Object.values(p.slots).flat().some((c) => c.id === id), 'only ids from the plan');
  }
});
