// Logging a wear and learning from it (src/core/wear.ts) against PGlite: what was shown, undo, likes, races.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openMemoryDb } from '../src/adapters/db.ts';
import { featuresOf } from '../src/core/compose.ts';
import { DEFAULT_SETTINGS, SAMPLE_ITEMS } from '../src/core/defaults.ts';
import { replay } from '../src/core/learn.ts';
import { listFeedback, loadPreferences } from '../src/core/learn-store.ts';
import * as repo from '../src/core/repo.ts';
import { washLimitFor } from '../src/core/rules.ts';
import { migrate } from '../src/core/schema.ts';
import { feel, likeWorn, logWear, planDay, rememberShown, skipPiece, unlikeWorn, unlogWear } from '../src/core/wear.ts';
import type { Db, Item, Settings } from '../src/types.ts';

const D = '2026-12-10'; // a Thursday: the routine says office
const S: Settings = DEFAULT_SETTINGS; // no city: no weather, no network
let db: Db;
let items: Item[];
const realFetch = globalThis.fetch;

before(async () => {
  db = await openMemoryDb();
  await migrate(db);
  // A fixed forecast for the one test that sets a city: high 14.8, low 6.3.
  globalThis.fetch = (async () =>
    Response.json({ daily: { temperature_2m_max: [14.8], temperature_2m_min: [6.3], precipitation_probability_max: [0], weather_code: [0] } })) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await db.close();
});
beforeEach(async () => {
  await db.query('truncate items, outfits, outfit_items, rejections, day_plans, feedback, preferences, shown_suggestions restart identity cascade');
  for (const n of SAMPLE_ITEMS) {
    await repo.insertItem(db, { ...n, wears_before_wash: n.wears_before_wash !== undefined ? n.wears_before_wash : washLimitFor(n.subcategory, n.category, S) });
  }
  items = await repo.listItems(db);
});

const id = (name: string) => items.find((i) => i.name === name)!.id;
/** Plans the moments and shows them, as `ootd today` and the Today page do. */
async function show(occasions: string[], settings = S) {
  const day = await planDay(db, settings, { date: D, occasions });
  await rememberShown(db, D, day);
  return day.moments;
}
const wear = (occasion: string, item_ids: number[], over: { oncePerMoment?: boolean; liked?: boolean; date?: string } = {}, settings = S) =>
  logWear(db, settings, { date: D, today: D, occasion, item_ids, ...over });
const chosen = async () => (await listFeedback(db)).filter((e) => e.kind === 'chosen').map((e) => ({ against: e.against!.item_ids, weight: e.weight }));
/** The stored model is exactly a replay of the log. */
async function consistent() {
  const live = await loadPreferences(db);
  assert.deepEqual({ ...replay(await listFeedback(db)), updated_at: live.updated_at }, live);
  return live;
}

// ---- learning against what was shown ----

test('scenario A: a one-moment view is what the wear is learned against, not a recomputed day', async () => {
  await repo.setDayPlan(db, D, ['office', 'dinner']); // the full day would carry dinner over from the office
  const [dinner] = await show(['dinner']);
  const s = dinner!.suggestions;
  assert.ok(s.length >= 2);
  await wear('dinner', s[1]!.item_ids, { oncePerMoment: true });
  assert.deepEqual(await chosen(), [{ against: s[0]!.item_ids, weight: 1 }], 'passed over the one shown above it, nothing else');
  assert.equal((await consistent()).signals, 1);
});

test('scenario B: feeling cold after the view changes later suggestions, not what this wear is learned against', async () => {
  const lisbon: Settings = { ...S, city: { name: 'Lisbon', latitude: 38.72, longitude: -9.15, timezone: 'Europe/Lisbon' } };
  const [office] = await show(['office'], lisbon);
  const s = office!.suggestions;
  for (const day of [D, '2026-12-09', '2026-12-08']) await feel(db, day, 'too_cold');
  const now = (await planDay(db, lisbon, { date: D, occasions: ['office'] })).moments[0]!;
  assert.notDeepEqual(now.warmth, office!.warmth, 'the recomputed moment differs');
  await wear('office', s[1]!.item_ids, { oncePerMoment: true }, lisbon);
  assert.deepEqual(await chosen(), [{ against: s[0]!.item_ids, weight: 1 }]);
  assert.equal((await consistent()).comfort_offset_c, 3);
});

test('nothing shown for the moment: nothing learned', async () => {
  await show(['office']);
  const [dinner] = (await planDay(db, S, { date: D, occasions: ['dinner'] })).moments; // planned, never shown
  await wear('dinner', dinner!.suggestions[1]!.item_ids);
  assert.deepEqual(await listFeedback(db), []);
  assert.equal((await loadPreferences(db)).signals, 0);
});

test('ranks are matched on core pieces: the top one without its belt and with a watch is still the top one', async () => {
  const [office] = await show(['office']);
  const s = office!.suggestions;
  const belt = s[0]!.item_ids.find((x) => items.find((i) => i.id === x)!.category === 'accessory');
  assert.ok(belt, 'the top suggestion comes with a belt');
  await wear('office', [...s[0]!.item_ids.filter((x) => x !== belt), id('silver watch')]);
  assert.deepEqual(await chosen(), s.slice(1).map((x) => ({ against: x.item_ids, weight: 0.25 })), 'a mild win, not an outfit of their own');
  assert.equal((await consistent()).signals, 0.25 * (s.length - 1), 'a weight-0.25 comparison counts a quarter toward the ramp');
});

test('an outfit of their own beat everything shown, at half weight', async () => {
  const [office] = await show(['office']);
  const s = office!.suggestions;
  const own = [id('blue striped linen shirt'), id('beige linen trousers'), id('brown leather loafers')];
  assert.ok(!s.some((x) => own.every((i) => x.item_ids.includes(i))));
  await wear('office', own);
  assert.deepEqual(await chosen(), s.map((x) => ({ against: x.item_ids, weight: 0.5 })));
  for (const e of await listFeedback(db)) for (const v of Object.values(e.features!)) if (typeof v === 'number') assert.ok(Number.isFinite(v));
  await consistent();
});

test('an outfit with no core piece teaches nothing, and its features stay finite', async () => {
  const [office] = await show(['office']);
  const watch = [id('silver watch')];
  const f = featuresOf(office!, watch, items);
  for (const [k, v] of Object.entries(f)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} = ${v}`);
  assert.equal(JSON.stringify(f), JSON.stringify(JSON.parse(JSON.stringify(f))), 'round-trips through jsonb unchanged');
  const { outfit } = await wear('office', watch, { liked: true });
  await likeWorn(db, outfit, S);
  assert.deepEqual(await listFeedback(db), []);
});

// ---- undo, likes ----

test('undo forgets what the wear taught; undoing it again is a no-op', async () => {
  const [office] = await show(['office']);
  const s = office!.suggestions;
  const { outfit } = await wear('office', s[2]!.item_ids, { oncePerMoment: true });
  await likeWorn(db, outfit, S);
  assert.equal((await listFeedback(db)).length, 3, 'two passed over, one like');
  const removed = await unlogWear(db, outfit.id);
  assert.equal(removed?.id, outfit.id);
  assert.deepEqual(await listFeedback(db), []);
  assert.equal((await consistent()).signals, 0);
  assert.equal(await unlogWear(db, outfit.id), null);
  // The corrected choice is learned on its own, and the moment can be logged again.
  await wear('office', s[0]!.item_ids, { oncePerMoment: true });
  assert.deepEqual(await chosen(), s.slice(1).map((x) => ({ against: x.item_ids, weight: 0.25 })));
  await consistent();
});

test('unlike forgets the like; a second like learns nothing more', async () => {
  const [office] = await show(['office']);
  const { outfit } = await wear('office', office!.suggestions[1]!.item_ids, { liked: true });
  await likeWorn(db, outfit, S);
  await Promise.all([likeWorn(db, outfit, S), likeWorn(db, outfit, S)]);
  assert.equal((await listFeedback(db)).filter((e) => e.kind === 'liked').length, 1);
  assert.equal((await consistent()).signals, 2, 'one comparison and one like');
  await unlikeWorn(db, outfit.id);
  assert.deepEqual((await listFeedback(db)).map((e) => e.kind), ['chosen']);
  assert.equal((await consistent()).signals, 1);
});

// ---- one outfit per moment ----

test('two logs of one moment at once: exactly one outfit, counted once', async () => {
  const [office] = await show(['office']);
  const ids = office!.suggestions[1]!.item_ids;
  const results = await Promise.allSettled([wear('office', ids, { oncePerMoment: true }), wear('office', ids, { oncePerMoment: true })]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.match(refused.reason.message, /already logged for office/);
  assert.equal((await repo.listOutfits(db, { since: D, until: D })).length, 1);
  for (const i of await repo.listItems(db)) if (ids.includes(i.id)) assert.equal(i.wears_since_wash, 1, i.name);
  assert.equal((await listFeedback(db)).length, 1, 'learned once');
  await consistent();
});

test('repo.insertOutfit onlyIfNoneFor: null and no wash count when the moment is taken', async () => {
  const o = { worn_on: D, occasion: 'office', weather: null, liked: false, item_ids: [id('navy oxford shirt')] };
  assert.ok(await repo.insertOutfit(db, o, { onlyIfNoneFor: { date: D, occasion: 'office' } }));
  assert.equal(await repo.insertOutfit(db, { ...o, item_ids: [id('grey chinos')] }, { onlyIfNoneFor: { date: D, occasion: 'office' } }), null);
  assert.equal((await repo.getItem(db, id('grey chinos')))!.wears_since_wash, 0);
  assert.ok(await repo.insertOutfit(db, o, { onlyIfNoneFor: { date: D, occasion: 'dinner' } }));
});

// ---- the day ----

test('an outfit logged today for an occasion the day lacks joins the day; other dates are left alone', async () => {
  const [dinner] = (await planDay(db, S, { date: D, occasions: ['dinner'] })).moments;
  await wear('dinner', dinner!.suggestions[0]!.item_ids);
  assert.deepEqual(await repo.getDayPlan(db, D), ['office', 'dinner']);
  await wear('office', [id('navy oxford shirt'), id('grey chinos')]);
  assert.deepEqual(await repo.getDayPlan(db, D), ['office', 'dinner'], 'already part of the day');
  await wear('party', [id('navy oxford shirt')], { date: '2026-12-08' });
  assert.equal(await repo.getDayPlan(db, '2026-12-08'), null);
});

// ---- the model stays a replay of the log ----

test('live and replayed preferences are identical after a mixed sequence', async () => {
  await repo.setDayPlan(db, D, ['office', 'dinner']);
  const [office, dinner] = await show(['office', 'dinner']);
  const o = await wear('office', office!.suggestions[1]!.item_ids, { oncePerMoment: true });
  await consistent();
  const d = await wear('dinner', dinner!.suggestions[0]!.item_ids, { oncePerMoment: true, liked: true });
  await consistent();
  await skipPiece(db, D, id('black t-shirt'));
  await feel(db, D, 'too_cold');
  await likeWorn(db, o.outfit, S);
  await consistent();
  await unlikeWorn(db, d.outfit.id);
  await unlogWear(db, o.outfit.id);
  const live = await consistent();
  assert.deepEqual((await listFeedback(db)).map((e) => e.kind), [...dinner!.suggestions.slice(1).map(() => 'chosen'), 'rejected_item', 'too_cold']);
  assert.equal(live.comfort_offset_c, 1);
  assert.equal(live.signals, 0.25 * (dinner!.suggestions.length - 1) + 0.5);
});
