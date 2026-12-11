import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openMemoryDb } from '../src/adapters/db.ts';
import {
  emptyPreferences,
  explainPreferences,
  FEATURE_NAMES,
  featureVector,
  preferenceBonus,
  replay,
  updateComfort,
  updateLiked,
  updatePairwise,
  updateRejectedItem,
} from '../src/core/learn.ts';
import type { FeedbackEvent } from '../src/core/learn.ts';
import { listFeedback, loadPreferences, recordFeedback, savePreferences } from '../src/core/learn-store.ts';
import { migrate } from '../src/core/schema.ts';
import type { Db, OutfitFeatures, Preferences } from '../src/types.ts';

const NOW = '2026-12-10T08:00:00.000Z';
type Outfit = { features: OutfitFeatures; item_ids: number[] };

// ---- a simulated closet and owners ----

function rng(seed: number) {
  let h = seed | 0;
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COLORFUL = ['earth', 'blue', 'green', 'red', 'pink', 'purple', 'yellow'];

function randomOutfit(r: () => number, must?: number): Outfit {
  const pick = (n: number) => Math.floor(r() * n);
  const tonal = r() < 0.25;
  const neutral_only = !tonal && r() < 0.3;
  const accents = neutral_only ? 0 : tonal ? 1 : 1 + pick(3);
  const families = neutral_only
    ? ['neutral']
    : tonal
      ? [COLORFUL[pick(7)]!]
      : [...new Set(['neutral', ...Array.from({ length: accents }, () => COLORFUL[pick(7)]!)])].sort();
  const ids = new Set<number>(must ? [must] : []);
  while (ids.size < 3 + pick(2)) ids.add(1 + pick(30));
  return {
    item_ids: [...ids].sort((a, b) => a - b),
    features: {
      color: 0.4 + 0.6 * r(),
      rotation: r(),
      formality: 0.5 + 0.5 * r(),
      pattern: r() < 0.9 ? 1 : 0,
      accents,
      tonal,
      neutral_only,
      contrast: r(),
      formality_mean: 1 + 4 * r(),
      bold_patterns: r() < 0.2 ? 1 : 0,
      families,
    },
  };
}

const lovesCalm = (o: Outfit) => o.features.tonal || o.features.neutral_only;

/** `n` random pairs; the owner picks by `prefers` (true/false), or flips a coin when it can't tell them apart. */
function simulate(n: number, prefers: (o: Outfit) => boolean, seed = 1, pair = (r: () => number) => [randomOutfit(r), randomOutfit(r)]) {
  const r = rng(seed);
  let prefs = emptyPreferences(NOW);
  for (let k = 0; k < n; k++) {
    const [a, b] = pair(r) as [Outfit, Outfit];
    const aWins = prefers(a) !== prefers(b) ? prefers(a) : r() < 0.5;
    prefs = aWins ? updatePairwise(prefs, a, b) : updatePairwise(prefs, b, a);
  }
  return prefs;
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
const testSet = Array.from({ length: 300 }, ((r) => () => randomOutfit(r))(rng(999)));

// ---- inputs ----

test('featureVector: ~18 named inputs, each in [-1, 1], NaN-safe', () => {
  assert.equal(FEATURE_NAMES.length, 18);
  for (const o of testSet) {
    const x = featureVector(o.features);
    assert.deepEqual(Object.keys(x), [...FEATURE_NAMES]);
    for (const v of Object.values(x)) assert.ok(v >= -1 && v <= 1);
  }
  const x = featureVector({ ...testSet[0]!.features, color: NaN, formality_mean: Infinity });
  assert.equal(x.color, 0);
  assert.equal(x.formality_mean, 0);
});

// ---- convergence ----

test('an owner who picks tonal or all-neutral outfits: after 40 comparisons the bonus clearly favors them', () => {
  const prefs = simulate(40, lovesCalm);
  assert.equal(prefs.signals, 40);
  const bonus = preferenceBonus(prefs, { explore: false })!;
  const calm = testSet.filter(lovesCalm).map((o) => bonus(o.features, o.item_ids));
  const loud = testSet.filter((o) => !lovesCalm(o)).map((o) => bonus(o.features, o.item_ids));
  assert.ok(mean(calm) - mean(loud) > 0.05, `calm ${mean(calm)} vs loud ${mean(loud)}`);
  // and it ranks a random calm outfit over a random loud one most of the time
  let right = 0;
  for (let k = 0; k < calm.length; k++) if (calm[k]! > loud[k % loud.length]!) right++;
  assert.ok(right / calm.length > 0.8, `pairwise accuracy ${right / calm.length}`);
  assert.ok(prefs.weights.tonal!.mean > 0 && prefs.weights.neutral_only!.mean > 0);
});

test('an owner who loves one piece: its bias turns positive and is the highest', () => {
  // Item 7 is in one of each pair of suggestions; the owner always takes that one.
  const prefs = simulate(40, (o) => o.item_ids.includes(7), 2, (r) => (r() < 0.5 ? [randomOutfit(r, 7), randomOutfit(r)] : [randomOutfit(r), randomOutfit(r, 7)]));
  const seven = prefs.items['7']!.mean;
  assert.ok(seven > 0.3, `bias ${seven}`);
  for (const [id, b] of Object.entries(prefs.items)) if (id !== '7') assert.ok(b.mean < seven, `item ${id} ${b.mean} ≥ ${seven}`);
});

// ---- bounds ----

test('undefined at 0 signals; |bonus| ≤ 0.15 even for extreme weights; ramps with signals', () => {
  assert.equal(preferenceBonus(emptyPreferences(NOW)), undefined);
  const extreme: Preferences = {
    ...emptyPreferences(NOW),
    signals: 500,
    weights: Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, { mean: (i % 2 ? 1 : -1) * 1000, precision: 1e-6 }])),
    items: { 1: { mean: 1e9, precision: 1e-9 } },
  };
  for (const explore of [true, false]) {
    const bonus = preferenceBonus(extreme, { seed: 'x', explore })!;
    for (const o of testSet) {
      const b = bonus(o.features, o.item_ids);
      assert.ok(Number.isFinite(b) && Math.abs(b) <= 0.15, `bonus ${b}`);
    }
  }
  const learned = simulate(40, lovesCalm);
  const at = (signals: number) => preferenceBonus({ ...learned, signals }, { explore: false })!;
  const o = testSet.find(lovesCalm)!;
  const full = at(30)(o.features, o.item_ids);
  assert.ok(Math.abs(full) > 0.01);
  assert.ok(Math.abs(at(10)(o.features, o.item_ids) - full / 3) < 1e-12);
  assert.equal(at(300)(o.features, o.item_ids), full);
});

// ---- exploration ----

test('Thompson draws: same seed same draws, other seeds differ, spread shrinks with evidence', () => {
  const prefs = simulate(30, lovesCalm);
  const o = testSet[3]!;
  const draw = (p: Preferences, seed: string) => preferenceBonus(p, { seed })!(o.features, o.item_ids);
  assert.equal(draw(prefs, '2026-12-10:office'), draw(prefs, '2026-12-10:office'));
  assert.notEqual(draw(prefs, '2026-12-10:office'), draw(prefs, '2026-12-11:office'));
  assert.notEqual(draw(prefs, '2026-12-10:office'), draw(prefs, '2026-12-10:dinner'));
  // call order doesn't change a function's draws
  const f = preferenceBonus(prefs, { seed: 's' })!;
  const g = preferenceBonus(prefs, { seed: 's' })!;
  const late = testSet.slice(0, 20).map((x) => f(x.features, x.item_ids));
  const early = testSet.slice(0, 20).reverse().map((x) => g(x.features, x.item_ids)).reverse();
  assert.deepEqual(late, early);

  const seeds = Array.from({ length: 60 }, (_, k) => `day${k}`);
  const spread = (p: Preferences) => sd(seeds.map((s) => draw(p, s)));
  const few = spread(prefs);
  const many = spread(simulate(300, lovesCalm));
  assert.ok(many < few * 0.7, `spread ${few} → ${many}`);
});

// ---- the rest ----

const freeze = <T>(x: T) => structuredClone(x);

test('updates never mutate their input', () => {
  const prefs = simulate(5, lovesCalm);
  const before = freeze(prefs);
  const [a, b] = [testSet[0]!, testSet[1]!];
  const aBefore = freeze(a);
  updatePairwise(prefs, a, b, 0.5);
  updateLiked(prefs, a);
  updateRejectedItem(prefs, 3);
  updateComfort(prefs, 'too_cold');
  assert.deepEqual(prefs, before);
  assert.deepEqual(a, aBefore);
});

test('half weight moves the model less than a full comparison', () => {
  const [a, b] = [testSet[0]!, testSet[1]!];
  const p0 = emptyPreferences(NOW);
  const id = String(a.item_ids.find((x) => !b.item_ids.includes(x))!);
  const full = updatePairwise(p0, a, b, 1).items[id]!.mean;
  const half = updatePairwise(p0, a, b, 0.5).items[id]!.mean;
  assert.ok(full > half && half > 0);
});

test('liked: its pieces and its distinctive features move up, gently', () => {
  const tonal = testSet.find((o) => o.features.tonal)!;
  const p = updateLiked(emptyPreferences(NOW), tonal);
  assert.equal(p.signals, 1);
  for (const id of tonal.item_ids) {
    const m = p.items[id]!.mean;
    assert.ok(m > 0.02 && m < 0.2, `item ${id}: ${m}`);
  }
  assert.ok(p.weights.tonal!.mean > 0.05);
  // a like is liked-vs-typical: what every outfit has (black/white/grey present) barely moves
  const typicalish = { ...tonal, features: { ...tonal.features, families: ['neutral'] } };
  const q = updateLiked(emptyPreferences(NOW), typicalish);
  assert.ok(Math.abs(q.weights.fam_neutral!.mean) < Math.abs(q.weights.tonal!.mean) / 4);
  // ...and against average pieces: many likes don't lift every piece together (which would saturate the bonus)
  const r = rng(77);
  let many = simulate(20, lovesCalm);
  for (let k = 0; k < 100; k++) many = updateLiked(many, randomOutfit(r));
  assert.ok(Math.abs(mean(Object.values(many.items).map((b) => b.mean))) < 0.05);
});

test('rejected item: a gentle nudge down for that piece; taste weights untouched', () => {
  const p0 = simulate(30, lovesCalm);
  const p1 = updateRejectedItem(p0, 5);
  const step = p1.items['5']!.mean - p0.items['5']!.mean;
  assert.ok(step < -0.01 && step > -0.1, `step ${step}`);
  assert.deepEqual(p1.weights, p0.weights);
  assert.equal(p1.signals, p0.signals + 0.5, 'a half-weight signal counts half toward the ramp');
  const o = { ...testSet[0]!, item_ids: [5, 11, 12] };
  const drop = preferenceBonus(p0, { explore: false })!(o.features, o.item_ids) - preferenceBonus(p1, { explore: false })!(o.features, o.item_ids);
  assert.ok(drop > 0 && drop < 0.02, `bonus drop ${drop}`);
  assert.ok(updateRejectedItem(p1, 5).items['5']!.mean < p1.items['5']!.mean);
});

test('comfort: ±1°C per report, clamped to ±6, positive = runs cold', () => {
  let p = emptyPreferences(NOW);
  p = updateComfort(p, 'too_cold');
  assert.equal(p.comfort_offset_c, 1);
  for (let k = 0; k < 10; k++) p = updateComfort(p, 'too_cold');
  assert.equal(p.comfort_offset_c, 6);
  for (let k = 0; k < 20; k++) p = updateComfort(p, 'too_warm');
  assert.equal(p.comfort_offset_c, -6);
  assert.equal(p.signals, 0);
});

test('explanations: only with strong evidence, and they match the taste', () => {
  assert.deepEqual(explainPreferences({ ...emptyPreferences(NOW), signals: 50 }), []);
  assert.deepEqual(explainPreferences(simulate(40, () => false, 3)), []); // a coin-flipping owner
  const calm = simulate(80, lovesCalm);
  const said = explainPreferences(calm);
  assert.ok(said.length >= 2 && said.length <= 3, String(said));
  // (in this closet, all-neutral outfits are exactly the ones with no accent color)
  for (const s of said.slice(0, 2)) assert.match(s, /tonal|all-neutral|no accent color/);
  for (const s of said) assert.doesNotMatch(s, /You (like|enjoy) (several|bold|a bit of color)|rarely pick (tonal|all-neutral)/);
  assert.deepEqual(explainPreferences({ ...calm, signals: 9 }), []);
  const cold = updateComfort(updateComfort(calm, 'too_cold'), 'too_cold');
  assert.equal(explainPreferences(cold)[0], 'You run cold, so outfits are a touch warmer');
  assert.ok(explainPreferences(cold).length <= 3);
  assert.deepEqual(explainPreferences(updateComfort(emptyPreferences(NOW), 'too_cold')), []);
});

// ---- storage ----

let db: Db;
before(async () => {
  db = await openMemoryDb();
  await migrate(db);
});
after(() => db.close());
beforeEach(() => db.query('truncate feedback, preferences restart identity'));

test('store: empty → emptyPreferences; save/load round-trips', async () => {
  const empty = await loadPreferences(db);
  assert.deepEqual({ ...empty, updated_at: NOW }, emptyPreferences(NOW));
  const prefs = updateComfort(simulate(12, lovesCalm), 'too_cold');
  await savePreferences(db, prefs);
  await savePreferences(db, prefs); // upsert
  const loaded = await loadPreferences(db);
  assert.match(loaded.updated_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.deepEqual(loaded, { ...prefs, updated_at: loaded.updated_at });
  const [{ n }] = (await db.query<{ n: number }>('select count(*)::int as n from preferences')) as [{ n: number }];
  assert.equal(n, 1);
});

test('replay of the stored log equals the incrementally updated preferences', async () => {
  const r = rng(5);
  const log: FeedbackEvent[] = [];
  let prefs = emptyPreferences(NOW);
  for (let k = 0; k < 25; k++) {
    const [a, b] = [randomOutfit(r), randomOutfit(r)];
    const date = `2026-12-${String(1 + (k % 9)).padStart(2, '0')}`;
    const weight = k % 4 === 0 ? 0.5 : 1;
    prefs = updatePairwise(prefs, a, b, weight);
    log.push({ date, occasion: 'office', kind: 'chosen', ...a, against: b, weight });
    if (k % 5 === 0) {
      prefs = updateLiked(prefs, a);
      log.push({ date, occasion: 'office', kind: 'liked', ...a });
    }
    if (k % 6 === 0) {
      prefs = updateRejectedItem(prefs, b.item_ids[0]!);
      log.push({ date, occasion: null, kind: 'rejected_item', item_ids: [b.item_ids[0]!], features: null });
      log.push({ date, occasion: null, kind: 'rejected_pair', item_ids: [a.item_ids[0]!, b.item_ids[1]!], features: null });
    }
    if (k % 7 === 0) {
      prefs = updateComfort(prefs, k % 2 ? 'too_warm' : 'too_cold');
      log.push({ date, occasion: null, kind: k % 2 ? 'too_warm' : 'too_cold', item_ids: [], features: null });
    }
  }
  for (const e of log) await recordFeedback(db, e);
  const stored = await listFeedback(db);
  assert.equal(stored.length, log.length);
  assert.deepEqual(stored[0], { ...log[0], against: log[0]!.against, weight: 0.5 });
  assert.deepEqual(stored[2], { ...log[2], against: null, weight: 1 });
  assert.deepEqual(replay(stored, NOW), prefs);
  assert.deepEqual(replay(log, NOW), prefs);

  const since = await listFeedback(db, { since: '2026-12-09' });
  assert.ok(since.length > 0 && since.length < stored.length && since.every((e) => e.date === '2026-12-09'));
});

test('store: an unknown version is rebuilt from the log; broken beliefs reset to the prior', async () => {
  const [a, b] = [testSet[0]!, testSet[1]!];
  await recordFeedback(db, { date: '2026-12-10', occasion: 'office', kind: 'chosen', ...a, against: b });
  await db.query(`insert into preferences (id, value) values (1, '{"version": 99}'::jsonb)`);
  const rebuilt = await loadPreferences(db);
  assert.deepEqual({ ...rebuilt, updated_at: NOW }, updatePairwise(emptyPreferences(NOW), a, b));

  const broken = { ...emptyPreferences(NOW), signals: -3, comfort_offset_c: 40, weights: { tonal: { mean: 'x', precision: 0 } }, items: { 4: { mean: 1, precision: -1 }, 5: { mean: 0.2, precision: 5 } } };
  await db.query('update preferences set value = $1::jsonb where id = 1', [JSON.stringify(broken)]);
  const repaired = await loadPreferences(db);
  assert.deepEqual(repaired.weights, emptyPreferences(NOW).weights);
  assert.deepEqual(repaired.items, { 5: { mean: 0.2, precision: 5 } });
  assert.equal(repaired.signals, 0);
  assert.equal(repaired.comfort_offset_c, 6);
});

test('store: pairwise feedback without both outfits is refused', async () => {
  await assert.rejects(recordFeedback(db, { date: '2026-12-10', occasion: 'office', kind: 'chosen', ...testSet[0]! }), /both outfits/);
  await assert.rejects(recordFeedback(db, { date: '2026-12-10', occasion: null, kind: 'liked', item_ids: [1], features: null }), /features/);
  await assert.rejects(
    recordFeedback(db, { date: '2026-12-10', occasion: 'office', kind: 'chosen', ...testSet[0]!, against: testSet[1]!, weight: 2 }),
    /weight/,
  );
});
