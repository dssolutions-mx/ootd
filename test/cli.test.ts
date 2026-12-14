// End-to-end: drives the real CLI in a subprocess against a throwaway local-mode home.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import sharp from 'sharp';
import type { DayPlan, Item, Outfit, Report, Settings, TodayPlan } from '../src/types.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
let home: string;

function ootd(...args: string[]): { code: number; out: any } {
  const env: NodeJS.ProcessEnv = { ...process.env, OOTD_HOME: home };
  delete env.OOTD_DATABASE_URL;
  delete env.OOTD_BLOB_READ_WRITE_TOKEN;
  const res = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], { env, cwd: home, encoding: 'utf8' });
  assert.equal(res.stderr, '', `stderr for ${args.join(' ')}`);
  return { code: res.status ?? -1, out: JSON.parse(res.stdout) };
}

function ok(...args: string[]) {
  const { code, out } = ootd(...args);
  assert.equal(code, 0, `ootd ${args.join(' ')} failed: ${JSON.stringify(out)}`);
  return out;
}

function fails(pattern: RegExp, ...args: string[]) {
  const { code, out } = ootd(...args);
  assert.equal(code, 1, `expected ootd ${args.join(' ')} to fail`);
  assert.match(out.error, pattern);
}

const pick = (plan: TodayPlan) => [plan.slots.top[0]!.id, plan.slots.bottom[0]!.id, plan.slots.shoes[0]!.id];
const only = (day: DayPlan) => day.moments[0]!;

describe('ootd CLI (local mode)', () => {
  before(() => {
    home = mkdtempSync(join(tmpdir(), 'ootd-cli-'));
  });
  after(() => rmSync(home, { recursive: true, force: true }));

  test('asks for init before anything else', () => fails(/run ootd init/, 'list'));

  test('init --sample creates a usable closet', () => {
    const out = ok('init', '--sample');
    assert.equal(out.db, 'pglite');
    assert.equal(out.photos, 'local');
    assert.ok(out.sample_items >= 15);
    fails(/empty closet/, 'init', '--sample');
    ok('init'); // idempotent
  });

  test('today → wore → rotation → undo', () => {
    const plan: TodayPlan = only(ok('today', '--date', '2026-12-10', '--occasion', 'casual'));
    assert.equal(plan.occasion, 'casual');
    assert.equal(plan.weather, null); // no city set
    const ids = pick(plan);

    const worn = ok('wore', ...ids.map(String), '--date', '2026-12-10', '--occasion', 'casual');
    assert.deepEqual([...worn.outfit.item_ids].sort(), [...ids].sort());
    assert.deepEqual(worn.warnings, []);

    const next: TodayPlan = only(ok('today', '--date', '2026-12-11', '--occasion', 'casual'));
    assert.notEqual(next.slots.top[0]?.id, ids[0], "yesterday's top should not lead the next day");

    const repeat = ok('wore', ...ids.map(String), '--date', '2026-12-12');
    assert.ok(repeat.warnings.some((w: string) => /same|repeat|already/i.test(w)), JSON.stringify(repeat.warnings));

    const undone = ok('undo');
    assert.equal(undone.removed.id, repeat.outfit.id);
    const history: Outfit[] = ok('history', '--days', '3650');
    assert.equal(history.length, 1);
  });

  test('reject pairs show up in the plan', () => {
    const plan: TodayPlan = only(ok('today', '--date', '2026-12-13'));
    const [a, b] = [plan.slots.top[0]!.id, plan.slots.bottom[0]!.id];
    ok('reject', String(a), String(b));
    const after: TodayPlan = only(ok('today', '--date', '2026-12-13'));
    assert.ok(after.avoid_pairs.some(([x, y]) => x === Math.min(a, b) && y === Math.max(a, b)));
  });

  test('laundry counts and resets', () => {
    const before: Item[] = ok('list');
    assert.ok(before.some((i) => i.wears_since_wash > 0));
    assert.ok(ok('laundry-done').reset >= before.length);
    assert.ok((ok('list') as Item[]).every((i) => i.wears_since_wash === 0));
  });

  test('add validates agent input', () => {
    fails(/needs --data/, 'add');
    fails(/not valid JSON/, 'add', '--data', '{oops');
    fails(/missing required field: colors/, 'add', '--data', '{"name":"x","category":"top","subcategory":"tee","formality":2,"warmth":2}');
    fails(/category must be one of/, 'add', '--data', '{"name":"x","category":"hat","subcategory":"cap","colors":["red"],"formality":2,"warmth":2}');
    fails(/formality must be an integer/, 'add', '--data', '{"name":"x","category":"top","subcategory":"tee","colors":["red"],"formality":9,"warmth":2}');
    fails(/unknown field/, 'add', '--data', '{"name":"x","category":"top","subcategory":"tee","colors":["red"],"formality":2,"warmth":2,"size":"M"}');
  });

  test('add with a photo, then show and photo', async () => {
    const photo = join(home, 'shirt.png');
    await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#1f3a5f' } }).png().toFile(photo);
    const item: Item = ok('add', '--photo', photo, '--data', JSON.stringify({ name: 'navy oxford shirt', category: 'top', subcategory: 'Shirt', colors: ['Navy'], formality: 3, warmth: 2 }));
    assert.equal(item.subcategory, 'shirt');
    assert.deepEqual(item.colors, ['navy']);
    assert.equal(item.wears_before_wash, 1); // from wash_defaults.shirt
    assert.ok(item.photo_pathname);
    const { url } = ok('photo', String(item.id));
    assert.ok(existsSync(url), url);
    const meta = await sharp(url).metadata();
    assert.equal(Math.max(meta.width!, meta.height!), 1024);
    assert.equal(ok('show', String(item.id)).item.id, item.id);
    assert.ok((ok('find', 'oxford') as Item[]).some((i) => i.id === item.id));
  });

  test('add --photo measures the colors when none are given', async () => {
    // A camel garment laid on a white sheet under a warm cast: the sheet is the white reference.
    const photo = join(home, 'camel-on-sheet.png');
    const garment = await sharp({ create: { width: 900, height: 1100, channels: 3, background: '#b08a5e' } }).png().toBuffer();
    await sharp({ create: { width: 1600, height: 1600, channels: 3, background: '#f4ece0' } })
      .composite([{ input: garment, left: 350, top: 250 }])
      .png()
      .toFile(photo);
    const item: Item = ok('add', '--photo', photo, '--data', JSON.stringify({ name: 'camel overshirt', category: 'outerwear', subcategory: 'overshirt', formality: 2, warmth: 3 }));
    assert.ok(item.palette.length >= 1, JSON.stringify(item.palette));
    assert.equal(item.colors[0], item.palette[0]!.name);
    assert.ok(['camel', 'tan', 'cognac', 'sand'].includes(item.colors[0]!), `measured ${item.colors[0]} (${item.palette[0]!.hex})`);
    fails(/missing required field: colors/, 'add', '--data', JSON.stringify({ name: 'x', category: 'top', subcategory: 'tee', formality: 2, warmth: 2 }));
  });

  test('wore rejects unknown and retired items', () => {
    fails(/99999/, 'wore', '99999', '--occasion', 'office');
    const [first] = ok('list') as Item[];
    ok('retire', String(first!.id));
    fails(/retired/, 'wore', String(first!.id), '--occasion', 'office');
  });

  test('delete removes only never-worn items', () => {
    const items: Item[] = ok('list');
    const worn = items.find((i) => i.wear_count > 0)!;
    const unworn = items.filter((i) => i.wear_count === 0).slice(0, 2);
    fails(/use ootd retire/, 'delete', String(unworn[0]!.id), String(worn.id));
    assert.ok(ok('show', String(unworn[0]!.id)).item, 'nothing deleted when one id is refused');
    const { deleted } = ok('delete', ...unworn.map((i) => String(i.id)));
    assert.deepEqual(deleted.map((i: Item) => i.id), unworn.map((i) => i.id));
    fails(/no item with id/, 'show', String(unworn[0]!.id));
  });

  test('a day with several moments: gym, office, dinner', () => {
    const date = '2026-12-16'; // a Wednesday: the routine says office
    assert.deepEqual(ok('day', '--date', date).occasions, ['office']);
    assert.deepEqual(ok('day', '--date', date, '--set', 'gym,office').occasions, ['gym', 'office']);
    const set = ok('day', '--date', date, '--add', 'dinner');
    assert.deepEqual(set.occasions, ['gym', 'office', 'dinner']);
    assert.equal(set.custom, true);
    fails(/twice/, 'day', '--date', date, '--add', 'gym');

    const day: DayPlan = ok('today', '--date', date);
    assert.deepEqual(day.moments.map((m) => m.occasion), ['gym', 'office', 'dinner']);
    const [gym, office, dinner] = day.moments;
    assert.equal(gym!.active, true);
    assert.equal(dinner!.evening, true);
    assert.equal(dinner!.carry_from, 'office', 'dinner starts from the office outfit');

    // Several moments: wore must be told which one.
    const g = gym!.suggestions[0]!;
    assert.ok(g, 'a gym outfit exists in the sample closet');
    fails(/--occasion <one of gym, office, dinner>/, 'wore', ...g.item_ids.map(String), '--date', date);
    assert.equal(ok('wore', ...g.item_ids.map(String), '--date', date, '--occasion', 'gym').outfit.occasion, 'gym');
    const o = office!.suggestions[0]!;
    assert.ok(!o.item_ids.some((id) => g.item_ids.includes(id) && gym!.slots.top.some((c) => c.id === id)), 'no gym top at the office');
    assert.equal(ok('wore', ...o.item_ids.map(String), '--date', date, '--occasion', 'office').outfit.occasion, 'office');

    const after: DayPlan = ok('today', '--date', date);
    assert.ok(after.moments[0]!.worn && after.moments[1]!.worn && !after.moments[2]!.worn);
    const d = after.moments[2]!.suggestions[0]!;
    assert.ok(d.carried.length > 0, 'dinner keeps pieces from the office');

    fails(/an outfit is logged for office on 2026-12-16: change it first/, 'day', '--date', date, '--remove', 'office');
    assert.deepEqual(ok('day', '--date', date, '--add', 'party', '--remove', 'dinner').occasions, ['gym', 'office', 'party'], 'both apply');
    assert.deepEqual(ok('day', '--date', date, '--remove', 'party').occasions, ['gym', 'office']);
    assert.equal(ok('day', '--date', date, '--reset').custom, false);
  });

  test('day: an edit back to the routine is no override, for day and today alike', () => {
    const date = '2026-12-17'; // a Thursday: the routine says office
    assert.equal(ok('day', '--date', date, '--add', 'dinner').custom, true);
    const back = ok('day', '--date', date, '--remove', 'dinner');
    assert.deepEqual([back.occasions, back.custom], [['office'], false]);
    assert.equal(ok('day', '--date', date, '--set', 'gym,office').custom, true);
    assert.equal(ok('day', '--date', date, '--set', 'office').custom, false);
    assert.equal((ok('today', '--date', date) as DayPlan).custom, false);
  });

  test('today remembers what it showed; wore learns against it', () => {
    const day: DayPlan = ok('today', '--occasion', 'party'); // today, as the agent runs it each morning
    const s = only(day).suggestions;
    assert.ok(s.length >= 2, 'the sample closet dresses a party two ways');
    const before = ok('taste').signals;
    ok('wore', ...s[1]!.item_ids.map(String), '--occasion', 'party');
    assert.equal(ok('taste').signals, before + 1, 'passed over the one shown above it');
    ok('undo');
    assert.equal(ok('taste').signals, before, 'undo forgets it');
  });

  test('learning: feel and taste', () => {
    assert.equal(ok('feel', 'cold').comfort_offset_c, 1);
    assert.equal(ok('feel', 'cold').comfort_offset_c, 1, 'cold twice in one day is one cold day');
    assert.equal(ok('feel', 'warm').comfort_offset_c, 0);
    fails(/usage: ootd feel/, 'feel', 'hot');
    const taste = ok('taste');
    assert.equal(typeof taste.signals, 'number');
    assert.ok(Array.isArray(taste.statements));
  });

  test('today and day flags override one moment and stay until cleared', () => {
    const date = '2026-12-18';
    const set = ok('today', '--date', date, '--occasion', 'office', '--formality', '4-5', '--temp', '4', '--rain', '80', '--mood', 'dark');
    const office = only(set);
    assert.deepEqual(office.formality, { min: 4, max: 5 });
    assert.equal(office.override?.temp_c, 4);
    assert.equal(office.override?.rain, 80);
    assert.equal(office.override?.mood, 'dark');
    assert.equal(office.need_outerwear, true);
    assert.equal(office.weather, null, 'no city, so there is no forecast to replace');
    const again = only(ok('today', '--date', date, '--occasion', 'office'));
    assert.equal(again.override?.temp_c, 4, 'the next look at this moment keeps the override');
    const other = only(ok('today', '--date', '2026-12-19', '--occasion', 'office'));
    assert.equal(other.override?.temp_c ?? null, null);
    const viaDay = ok('day', '--date', date, '--occasion', 'dinner', '--temp', '12');
    assert.equal(viaDay.overrides.dinner.temp_c, 12);
    assert.equal(viaDay.overrides.office.mood, 'dark', 'dinner’s temperature does not clear the office');
    const cleared = only(ok('today', '--date', date, '--occasion', 'office', '--clear'));
    assert.equal(cleared.override?.mood ?? null, null);
    assert.equal(cleared.formality.min, 3);
    fails(/--clear resets/, 'today', '--date', date, '--clear', '--temp', '10');
    fails(/--formality must look like/, 'today', '--date', date, '--formality', 'formal');
  });

  test('report and settings', () => {
    const report: Report = ok('report', '--days', '60');
    assert.ok(report.totals.active > 0);
    const settings: Settings = ok('settings', 'set', 'repeat_window_days', '14');
    assert.equal(settings.repeat_window_days, 14);
    const routine: Settings = ok('settings', 'set', 'routine', '{"sat":"gym"}');
    assert.deepEqual(routine.routine.sat, ['gym'], 'a plain name is a one-moment day');
    assert.deepEqual(routine.routine.mon, ['office'], 'partial update keeps the rest');
    fails(/unknown setting/, 'settings', 'set', 'nope', '1');
    fails(/whole number from 1 to 365/, 'settings', 'set', 'repeat_window_days', '"soon"');
    fails(/whole number from 1 to 365/, 'settings', 'set', 'repeat_window_days', '1e10');
    fails(/routine.mon must be a non-empty string/, 'settings', 'set', 'routine', '{"mon":5}');
    fails(/must be \{"min":n,"max":n\}/, 'settings', 'set', 'occasions', '{"office":3}');
    const both: Settings = ok('settings', 'set', 'routine', '{"sun":["gym","dinner"]}');
    assert.deepEqual(both.routine.sat, ['gym'], 'an earlier partial update survives the next one');
    assert.deepEqual(both.routine.sun, ['gym', 'dinner']);
    fails(/--date must be a real date/, 'today', '--date', '2026-02-31');
    fails(/unknown command/, 'dance');
  });
});
