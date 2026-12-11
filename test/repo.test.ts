import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { openDb, openMemoryDb } from '../src/adapters/db.ts';
import * as repo from '../src/core/repo.ts';
import { migrate } from '../src/core/schema.ts';
import type { Db, NewItem, Weather } from '../src/types.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

let db: Db;
before(async () => {
  db = await openMemoryDb();
  await migrate(db);
  await migrate(db); // idempotent
});
after(() => db.close());
beforeEach(() => db.query('truncate items, outfits, outfit_items, rejections, settings, login_throttle restart identity cascade'));

const add = (over: Partial<NewItem> & { wears_before_wash?: number | null } = {}) =>
  repo.insertItem(db, {
    name: 'navy oxford shirt',
    category: 'top',
    subcategory: 'shirt',
    colors: ['navy', 'white'],
    formality: 3,
    warmth: 2,
    wears_before_wash: 2,
    ...over,
  });

const weather: Weather = {
  date: '2026-12-10',
  temp_max_c: 24,
  temp_min_c: 12,
  precipitation_probability: 10,
  weather_code: 0,
  summary: 'clear',
};

test('migrate is idempotent and the db is pglite', async () => {
  assert.equal(db.kind, 'pglite');
  await migrate(db);
});

test('insertItem applies defaults and returns a full Item', async () => {
  const item = await add({ notes: undefined });
  assert.equal(item.id, 1);
  assert.equal(item.pattern, 'solid');
  assert.deepEqual(item.seasons, []);
  assert.deepEqual(item.colors, ['navy', 'white']);
  assert.equal(item.notes, null);
  assert.equal(item.photo_pathname, null);
  assert.equal(item.cutout_pathname, null);
  assert.equal(item.status, 'active');
  assert.equal(item.wears_since_wash, 0);
  assert.equal(item.wears_before_wash, 2);
  assert.equal(item.last_worn_on, null);
  assert.equal(item.wear_count, 0);
  assert.match(item.created_at, ISO);
  assert.deepEqual(await repo.getItem(db, item.id), item);
  assert.equal(await repo.getItem(db, 999), null);

  const shoes = await add({ name: 'loafers', category: 'shoes', subcategory: 'loafers', colors: [], seasons: ['fall', 'winter'], wears_before_wash: null, pattern: 'texture' });
  assert.equal(shoes.wears_before_wash, null);
  assert.deepEqual(shoes.colors, []);
  assert.deepEqual(shoes.seasons, ['fall', 'winter']);
  assert.equal(shoes.pattern, 'texture');
});

test('schema rejects out-of-range values', async () => {
  await assert.rejects(add({ formality: 6 }));
  await assert.rejects(add({ category: 'hat' as never }));
  await assert.rejects(add({ seasons: ['monsoon' as never] }));
});

test('updateItem changes only the given keys', async () => {
  const item = await add({ notes: 'gift' });
  const updated = await repo.updateItem(db, item.id, { name: 'navy shirt', colors: ['navy'], notes: null, photo_pathname: 'items/1.jpg', cutout_pathname: 'items/1.png', warmth: undefined });
  assert.equal(updated.name, 'navy shirt');
  assert.deepEqual(updated.colors, ['navy']);
  assert.equal(updated.notes, null);
  assert.equal(updated.cutout_pathname, 'items/1.png');
  assert.equal(updated.photo_pathname, 'items/1.jpg');
  assert.equal(updated.warmth, 2);
  assert.equal(updated.subcategory, 'shirt');
  assert.deepEqual(await repo.updateItem(db, item.id, {}), updated);
  assert.equal((await repo.updateItem(db, item.id, { status: 'retired' })).status, 'retired');
  await assert.rejects(repo.updateItem(db, 999, { name: 'x' }), { message: 'item 999 not found' });
  await assert.rejects(repo.updateItem(db, item.id, { 'name = 1; --': 'x' } as never), /unknown item field/);
});

test('listItems filters by status and category, ordered by category then name', async () => {
  await add({ name: 'b shirt' });
  await add({ name: 'a shirt' });
  await add({ name: 'chinos', category: 'bottom', subcategory: 'chinos' });
  const retired = await add({ name: 'old tee' });
  await repo.updateItem(db, retired.id, { status: 'retired' });

  assert.deepEqual((await repo.listItems(db)).map((i) => i.name), ['chinos', 'a shirt', 'b shirt']);
  assert.deepEqual((await repo.listItems(db, { status: 'retired' })).map((i) => i.name), ['old tee']);
  assert.equal((await repo.listItems(db, { status: 'all' })).length, 4);
  assert.deepEqual((await repo.listItems(db, { category: 'bottom' })).map((i) => i.name), ['chinos']);
});

test('findItems matches name, subcategory, notes and colors, active first', async () => {
  const retired = await add({ name: 'grey hoodie', subcategory: 'hoodie' });
  await repo.updateItem(db, retired.id, { status: 'retired' });
  await add({ name: 'chinos', category: 'bottom', subcategory: 'chinos', colors: ['Grey'] });
  await add({ name: 'tee', subcategory: 't-shirt', notes: 'the GREY one from Japan' });
  await add({ name: 'black tee', subcategory: 't-shirt', colors: ['black'] });

  assert.deepEqual((await repo.findItems(db, 'grey')).map((i) => i.name), ['chinos', 'tee', 'grey hoodie']);
  assert.deepEqual((await repo.findItems(db, 'T-SHIRT')).map((i) => i.name), ['black tee', 'tee']);
  assert.deepEqual(await repo.findItems(db, '%'), []); // wildcards are literal
});

test('insertOutfit logs items and bumps wash counts; derived fields follow the log', async () => {
  const shirt = await add();
  const chinos = await add({ name: 'chinos', category: 'bottom', subcategory: 'chinos' });
  const other = await add({ name: 'other' });

  const first = await repo.insertOutfit(db, { worn_on: '2026-12-01', occasion: 'office', weather, liked: false, item_ids: [chinos.id, shirt.id] });
  assert.equal(first.id, 1);
  assert.equal(first.worn_on, '2026-12-01');
  assert.equal(first.occasion, 'office');
  assert.deepEqual(first.weather, weather);
  assert.equal(first.liked, false);
  assert.deepEqual(first.item_ids, [shirt.id, chinos.id]);
  assert.match(first.created_at, ISO);

  await repo.insertOutfit(db, { worn_on: '2026-12-05', occasion: 'casual', weather: null, liked: true, item_ids: [shirt.id] });

  const s = (await repo.getItem(db, shirt.id))!;
  assert.equal(s.wears_since_wash, 2);
  assert.equal(s.wear_count, 2);
  assert.equal(s.last_worn_on, '2026-12-05');
  const c = (await repo.getItem(db, chinos.id))!;
  assert.equal(c.wears_since_wash, 1);
  assert.equal(c.last_worn_on, '2026-12-01');
  assert.equal((await repo.getItem(db, other.id))!.wear_count, 0);

  assert.deepEqual(await repo.recentWears(db, shirt.id), ['2026-12-05', '2026-12-01']);
  assert.deepEqual(await repo.recentWears(db, shirt.id, 1), ['2026-12-05']);
  assert.deepEqual(await repo.recentWears(db, other.id), []);
});

test('insertOutfit is atomic: an unknown item logs nothing', async () => {
  const shirt = await add();
  await assert.rejects(repo.insertOutfit(db, { worn_on: '2026-12-01', occasion: 'office', weather: null, liked: false, item_ids: [shirt.id, 999] }));
  assert.deepEqual(await repo.listOutfits(db), []);
  assert.equal((await repo.getItem(db, shirt.id))!.wears_since_wash, 0);
});

test('listOutfits, getOutfit and latestOutfit', async () => {
  const shirt = await add();
  const log = (worn_on: string) => repo.insertOutfit(db, { worn_on, occasion: 'office', weather: null, liked: false, item_ids: [shirt.id] });
  assert.equal(await repo.latestOutfit(db), null);
  const a = await log('2026-12-03');
  const b = await log('2026-12-01');
  const c = await log('2026-12-03');

  assert.deepEqual((await repo.listOutfits(db)).map((o) => o.id), [c.id, a.id, b.id]);
  assert.deepEqual((await repo.listOutfits(db, { since: '2026-12-02' })).map((o) => o.id), [c.id, a.id]);
  assert.deepEqual((await repo.listOutfits(db, { until: '2026-12-02' })).map((o) => o.id), [b.id]);
  assert.deepEqual(await repo.getOutfit(db, a.id), a);
  assert.equal(await repo.getOutfit(db, 999), null);
  assert.deepEqual(await repo.latestOutfit(db), c);
  for (const o of await repo.listOutfits(db)) assert.match(o.worn_on, DAY);
});

test('deleteOutfit returns the outfit and reverses wash counts, floored at 0', async () => {
  const shirt = await add();
  const chinos = await add({ name: 'chinos', category: 'bottom', subcategory: 'chinos' });
  const kept = await repo.insertOutfit(db, { worn_on: '2026-12-01', occasion: 'office', weather: null, liked: false, item_ids: [shirt.id] });
  const outfit = await repo.insertOutfit(db, { worn_on: '2026-12-02', occasion: 'office', weather, liked: false, item_ids: [shirt.id, chinos.id] });
  await repo.resetWash(db, [chinos.id]); // chinos washed after wearing: count is 0

  assert.deepEqual(await repo.deleteOutfit(db, outfit.id), outfit);
  assert.equal(await repo.getOutfit(db, outfit.id), null);
  const s = (await repo.getItem(db, shirt.id))!;
  assert.equal(s.wears_since_wash, 1);
  assert.equal(s.wear_count, 1);
  assert.equal(s.last_worn_on, '2026-12-01');
  assert.equal((await repo.getItem(db, chinos.id))!.wears_since_wash, 0);
  assert.equal((await repo.getItem(db, chinos.id))!.last_worn_on, null);
  assert.equal((await db.query('select * from outfit_items where outfit_id = $1', [outfit.id])).length, 0);
  assert.equal(await repo.deleteOutfit(db, outfit.id), null);
  assert.deepEqual(await repo.latestOutfit(db), kept);
});

test('setOutfitLiked', async () => {
  const shirt = await add();
  const outfit = await repo.insertOutfit(db, { worn_on: '2026-12-01', occasion: 'office', weather: null, liked: false, item_ids: [shirt.id] });
  assert.deepEqual(await repo.setOutfitLiked(db, outfit.id, true), { ...outfit, liked: true });
  assert.equal((await repo.getOutfit(db, outfit.id))!.liked, true);
  assert.equal((await repo.setOutfitLiked(db, outfit.id, false)).liked, false);
  await assert.rejects(repo.setOutfitLiked(db, 999, true), { message: 'outfit 999 not found' });
});

test('rejections', async () => {
  const a = await add();
  const b = await add({ name: 'chinos', category: 'bottom', subcategory: 'chinos' });
  const single = await repo.insertRejection(db, { item_a: a.id, item_b: null, rejected_on: '2026-12-10' });
  assert.deepEqual(single, { id: 1, item_a: a.id, item_b: null, rejected_on: '2026-12-10' });
  const pair = await repo.insertRejection(db, { item_a: a.id, item_b: b.id, rejected_on: '2026-12-09' });
  assert.deepEqual(await repo.listRejections(db), [single, pair]);
  await assert.rejects(repo.insertRejection(db, { item_a: 999, item_b: null, rejected_on: '2026-12-10' }));
});

test('resetWash: all items vs a subset', async () => {
  const a = await add();
  const b = await add({ name: 'b' });
  const c = await add({ name: 'c' });
  await repo.insertOutfit(db, { worn_on: '2026-12-01', occasion: 'office', weather: null, liked: false, item_ids: [a.id, b.id, c.id] });

  assert.equal(await repo.resetWash(db, [a.id, 999]), 1);
  const counts = (await repo.listItems(db)).map((i) => [i.id, i.wears_since_wash]).sort((x, y) => x[0]! - y[0]!);
  assert.deepEqual(counts, [[a.id, 0], [b.id, 1], [c.id, 1]]);
  assert.equal(await repo.resetWash(db), 3);
  assert.equal(await repo.resetWash(db, []), 3); // no ids = all
  assert.ok((await repo.listItems(db)).every((i) => i.wears_since_wash === 0));
});

test('settings upsert round-trip keeps JSON shapes', async () => {
  assert.deepEqual(await repo.getStoredSettings(db), {});
  const bands = [{ max_temp_c: 10, warmth: [4, 5], outerwear: true }];
  await repo.setSetting(db, 'warmth_bands', bands);
  await repo.setSetting(db, 'repeat_window_days', 14);
  await repo.setSetting(db, 'city', null);
  await repo.setSetting(db, 'repeat_window_days', 21);
  assert.deepEqual(await repo.getStoredSettings(db), { warmth_bands: bands, repeat_window_days: 21, city: null });
});

test('openDb without OOTD_DATABASE_URL persists PGlite under OOTD_HOME', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ootd-test-'));
  try {
    const first = await openDb({ OOTD_HOME: home });
    assert.equal(first.kind, 'pglite');
    await migrate(first);
    await repo.setSetting(first, 'repeat_window_days', 7);
    await first.close();

    const second = await openDb({ OOTD_HOME: home });
    assert.deepEqual(await repo.getStoredSettings(second), { repeat_window_days: 7 });
    await second.close();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('palette round-trips as jsonb on insert and update', async () => {
  const swatch = { hex: '#1f3a5f', name: 'navy', family: 'blue', neutral: true, share: 0.8, oklch: [0.33, 0.07, 255] as [number, number, number] };
  const item = await add({ palette: [swatch] });
  assert.deepEqual(item.palette, [swatch]);
  assert.deepEqual((await add()).palette, []);
  const updated = await repo.updateItem(db, item.id, { palette: [] });
  assert.deepEqual(updated.palette, []);
});

test('findItems matches every word anywhere, ignoring filler words', async () => {
  const shirt = await add({ name: 'navy oxford shirt', subcategory: 'shirt', colors: ['navy'] });
  await add({ name: 'grey chinos', subcategory: 'chinos', colors: ['grey'] });
  assert.deepEqual((await repo.findItems(db, 'navy shirt')).map((i) => i.id), [shirt.id]);
  assert.deepEqual((await repo.findItems(db, 'my Navy  Oxford')).map((i) => i.id), [shirt.id]);
  assert.deepEqual(await repo.findItems(db, 'navy chinos'), []);
  assert.deepEqual(await repo.findItems(db, 'my the'), []);
});

test('undoing an outfit from before the last wash leaves the wash count alone', async () => {
  const shirt = await add({ wears_before_wash: 3 });
  const first = await repo.insertOutfit(db, { worn_on: '2026-12-01', occasion: 'office', weather: null, liked: false, item_ids: [shirt.id] });
  await repo.resetWash(db, [shirt.id]);
  await repo.insertOutfit(db, { worn_on: '2026-12-05', occasion: 'office', weather: null, liked: false, item_ids: [shirt.id] });
  assert.equal((await repo.getItem(db, shirt.id))!.wears_since_wash, 1);
  await repo.deleteOutfit(db, first.id);
  assert.equal((await repo.getItem(db, shirt.id))!.wears_since_wash, 1, 'the post-wash wear still counts');
});

test('login throttle counts attempts in a window and resets', async () => {
  assert.equal(await repo.noteLoginAttempt(db, 10), 1);
  assert.equal(await repo.noteLoginAttempt(db, 10), 2);
  const parallel = await Promise.all(Array.from({ length: 5 }, () => repo.noteLoginAttempt(db, 10)));
  assert.deepEqual(parallel.toSorted((a, b) => a - b), [3, 4, 5, 6, 7], 'each attempt gets its own count');
  await repo.clearLoginAttempts(db);
  assert.equal(await repo.noteLoginAttempt(db, 10), 1);
  await db.query(`update login_throttle set window_start = now() - interval '11 minutes'`);
  assert.equal(await repo.noteLoginAttempt(db, 10), 1, 'a new window starts fresh');
});
