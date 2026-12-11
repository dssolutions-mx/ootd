#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openDb } from './adapters/db.ts';
import { measurePhoto, openPhotoStore } from './adapters/photos.ts';
import { geocodeCity, getWeather } from './adapters/weather.ts';
import { DEFAULT_SETTINGS, SAMPLE_ITEMS } from './core/defaults.ts';
import { mergeSettings } from './core/settings.ts';
import { ootdHome } from './core/paths.ts';
import * as repo from './core/repo.ts';
import { normalizeOverride, parseFormalityRange, parseMood, parseRain, parseTemp } from './core/override.ts';
import { addDays, buildReport, isDirty, momentsFor, todayIn, washLimitFor } from './core/rules.ts';
import { migrate } from './core/schema.ts';
import { explainPreferences } from './core/learn.ts';
import { loadPreferences } from './core/learn-store.ts';
import { dayMoments, feel, likeWorn, logWear, planDay, rejectPair, rememberShown, skipPiece, unlogWear } from './core/wear.ts';
import { parseDate, parseId, parseItemPatch, parseJson, parseMoments, parseNewItem, parseSettingValue } from './core/validate.ts';
import { CATEGORIES } from './types.ts';
import type { Category, Db, PhotoStore, Settings, Swatch } from './types.ts';

const HELP = `ootd — give your AI agent your closet.

Usage: ootd <command> [args] [--pretty]

  init [--city <name>] [--sample]       create the database; --sample adds example clothes
  add --data '<json>' [--photo <file>]  add a piece of clothing
  edit <id> [--data '<json>'] [--photo <file>]
  list [--category <c>] [--status active|retired|all] [--dirty]
  find <text>                           look up items by name, color, type
  show <id>  ·  photo <id>
  today [--date YYYY-MM-DD] [--occasion <o>] [--formality 3-4] [--temp 10] [--rain 60] [--mood neutral|earthy|dark|bright] [--clear]
  day [--add <o>] [--remove <o>] [--set a,b,c] [--reset] [--date] [--formality 3-4] [--temp 10] [--rain 60] [--mood …] [--clear]
  wore <id...> [--occasion <o>] [--date YYYY-MM-DD] [--liked]   --occasion is required on a day with several moments
  feel cold|warm                        tune how warmly ootd dresses you
  taste                                 what ootd has learned about your taste
  undo [<outfit-id>]  ·  like [<outfit-id>]
  reject <id> [<other-id>]              not this today / these two don't go together
  laundry-done [<id...>]  ·  retire <id>  ·  delete <id...> (never-worn only)
  history [--days 30]  ·  report [--days 60]
  settings  ·  settings set <key> <json>

Output is JSON. Full reference: https://github.com/dssolutions-mx/ootd/blob/main/docs/CLI.md`;

const OPTIONS = {
  data: { type: 'string' },
  photo: { type: 'string' },
  city: { type: 'string' },
  sample: { type: 'boolean' },
  category: { type: 'string' },
  status: { type: 'string' },
  dirty: { type: 'boolean' },
  occasion: { type: 'string' },
  date: { type: 'string' },
  liked: { type: 'boolean' },
  days: { type: 'string' },
  add: { type: 'string' },
  remove: { type: 'string' },
  set: { type: 'string' },
  reset: { type: 'boolean' },
  pretty: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  formality: { type: 'string' },
  temp: { type: 'string' },
  rain: { type: 'string' },
  mood: { type: 'string' },
  clear: { type: 'boolean' },
} as const;

type Flags = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'];

interface Ctx {
  db: Db;
  photos: PhotoStore;
  settings: Settings;
  flags: Flags;
  args: string[];
  today: string;
}

function loadEnv() {
  // Only ootd's own .env: a .env in whatever project the agent happens to run in must not redirect ootd's data.
  const file = join(ootdHome(), '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

function days(flag: string | undefined, fallback: number): number {
  if (flag === undefined) return fallback;
  if (!/^\d+$/.test(flag) || Number(flag) < 1) throw new Error('--days must be a positive integer');
  return Number(flag);
}

/** Up to three distinct color names from a measured palette, main color first. */
const colorNames = (palette: Swatch[]) => [...new Set(palette.map((s) => s.name))].slice(0, 3);

async function requireItem(db: Db, id: number) {
  const item = await repo.getItem(db, id);
  if (!item) throw new Error(`no item with id ${id}`);
  return item;
}

async function weatherFor(settings: Settings, date: string) {
  return settings.city ? getWeather(settings.city, date) : null;
}

/** Writes --formality/--temp/--rain/--mood/--clear onto each named moment. No flags is a no-op. */
async function saveOverrideFlags(db: Db, date: string, occasions: string[], flags: Flags) {
  const hasAny =
    flags.formality !== undefined || flags.temp !== undefined || flags.rain !== undefined || flags.mood !== undefined;
  if (!hasAny && !flags.clear) return;
  if (flags.clear && hasAny) {
    throw new Error('--clear resets the moment; leave off --formality, --temp, --rain and --mood');
  }
  const stored = await repo.listMomentOverrides(db, date);
  for (const occasion of occasions) {
    if (flags.clear) {
      await repo.setMomentOverride(db, date, occasion, null);
      continue;
    }
    const next = normalizeOverride({
      ...stored[occasion],
      ...(flags.formality !== undefined
        ? { formality_min: parseFormalityRange(flags.formality).min, formality_max: parseFormalityRange(flags.formality).max }
        : {}),
      ...(flags.temp !== undefined ? { temp_c: parseTemp(flags.temp) } : {}),
      ...(flags.rain !== undefined ? { rain: parseRain(flags.rain) } : {}),
      ...(flags.mood !== undefined ? { mood: parseMood(flags.mood) } : {}),
    });
    await repo.setMomentOverride(db, date, occasion, next);
  }
}

const commands: Record<string, (c: Ctx) => Promise<unknown>> = {
  async init({ db, photos, flags }) {
    await migrate(db);
    if (flags.city) await repo.setSetting(db, 'city', await geocodeCity(flags.city));
    let sample_items = 0;
    if (flags.sample) {
      if ((await repo.listItems(db, { status: 'all' })).length > 0) throw new Error('--sample only works on an empty closet');
      const settings = mergeSettings(await repo.getStoredSettings(db));
      for (const item of SAMPLE_ITEMS) {
        const wears_before_wash = item.wears_before_wash !== undefined ? item.wears_before_wash : washLimitFor(item.subcategory, item.category, settings);
        await repo.insertItem(db, { ...item, wears_before_wash });
        sample_items++;
      }
    }
    return { db: db.kind, photos: photos.kind, settings: mergeSettings(await repo.getStoredSettings(db)), sample_items };
  },

  async add({ db, photos, settings, flags }) {
    if (!flags.data) throw new Error('add needs --data \'<json>\'');
    const item = parseNewItem(parseJson('--data', flags.data), { colorsOptional: Boolean(flags.photo) });
    if (flags.photo && !existsSync(flags.photo)) throw new Error(`photo not found: ${flags.photo}`);
    if (flags.photo && !item.palette) {
      // Measured before inserting, so an unreadable photo adds nothing.
      item.palette = (await measurePhoto(readFileSync(flags.photo))).palette;
      if (!item.colors?.length) item.colors = colorNames(item.palette);
      if (!item.colors.length) throw new Error('could not measure any colors in that photo (too dark, or the garment blends into the background); pass "colors" in --data');
    }
    const wears_before_wash = item.wears_before_wash !== undefined ? item.wears_before_wash : washLimitFor(item.subcategory, item.category, settings);
    const created = await repo.insertItem(db, { ...item, wears_before_wash });
    if (!flags.photo) return created;
    try {
      const pathname = await photos.put(created.id, readFileSync(flags.photo));
      return await repo.updateItem(db, created.id, { photo_pathname: pathname });
    } catch (err) {
      throw new Error(`item ${created.id} was added, but its photo failed (${(err as Error).message}). Retry with: ootd edit ${created.id} --photo <file>`);
    }
  },

  async edit({ db, photos, flags, args }) {
    const id = parseId(args[0]);
    const before = await requireItem(db, id);
    if (!flags.data && !flags.photo) throw new Error('edit needs --data and/or --photo');
    if (flags.photo && !existsSync(flags.photo)) throw new Error(`photo not found: ${flags.photo}`); // before changing anything
    let item = flags.data ? await repo.updateItem(db, id, parseItemPatch(parseJson('--data', flags.data))) : before;
    if (flags.photo) {
      const image = readFileSync(flags.photo);
      const { palette } = await measurePhoto(image);
      const patch = parseItemPatch(flags.data ? parseJson('--data', flags.data) : {});
      // A new photo is a new measurement; explicit colors/palette in --data win.
      item = await repo.updateItem(db, id, {
        photo_pathname: await photos.put(id, image),
        ...(patch.palette ? {} : { palette }),
        ...(patch.colors || !palette.length ? {} : { colors: colorNames(palette) }),
      });
      if (before.photo_pathname) await photos.remove(before.photo_pathname).catch(() => {}); // an orphaned old photo is harmless
    }
    return item;
  },

  async list({ db, flags }) {
    const status = flags.status ?? 'active';
    if (!['active', 'retired', 'all'].includes(status)) throw new Error('--status must be active, retired or all');
    if (flags.category && !CATEGORIES.includes(flags.category as Category)) throw new Error(`--category must be one of: ${CATEGORIES.join(', ')}`);
    const items = await repo.listItems(db, { status: status as 'active' | 'retired' | 'all', category: flags.category as Category | undefined });
    return flags.dirty ? items.filter(isDirty) : items;
  },

  async find({ db, args }) {
    const text = args.join(' ').trim();
    if (!text) throw new Error('find needs some text, e.g. ootd find grey chinos');
    return repo.findItems(db, text);
  },

  async show({ db, photos, args }) {
    const item = await requireItem(db, parseId(args[0]));
    return {
      item,
      photo_url: item.photo_pathname ? await photos.link(item.photo_pathname) : null,
      recent_wears: await repo.recentWears(db, item.id, 10),
    };
  },

  async photo({ db, photos, args }) {
    const item = await requireItem(db, parseId(args[0]));
    if (!item.photo_pathname) throw new Error(`item ${item.id} has no photo; add one with: ootd edit ${item.id} --photo <file>`);
    return { id: item.id, url: await photos.link(item.photo_pathname) };
  },

  async today({ db, settings, flags, today }) {
    const date = flags.date ? parseDate(flags.date) : today;
    const explicit = flags.occasion ? parseMoments('--occasion', flags.occasion) : null;
    const occasions = explicit ?? (await dayMoments(db, settings, date));
    await saveOverrideFlags(db, date, occasions, flags);
    const day = await planDay(db, settings, { date, occasions: explicit ?? undefined });
    if (date === today) await rememberShown(db, date, day); // what wore learns against
    return day;
  },

  async day({ db, settings, flags, today }) {
    const date = flags.date ? parseDate(flags.date) : today;
    const routine = momentsFor(date, settings);
    const current = await dayMoments(db, settings, date);
    let next = flags.reset ? routine : flags.set ? parseMoments('--set', flags.set.split(',')) : current;
    if (flags.add) next = parseMoments('day', [...next, ...parseMoments('--add', flags.add)]);
    if (flags.remove) {
      const gone = parseMoments('--remove', flags.remove)[0]!;
      if (!next.includes(gone)) throw new Error(`${gone} isn't one of the day's moments (${next.join(', ')})`);
      const logged = await repo.listOutfits(db, { since: date, until: date });
      if (logged.some((o) => o.occasion === gone)) throw new Error(`an outfit is logged for ${gone} on ${date}: change it first (ootd undo <outfit-id>), then remove the moment`);
      next = next.filter((o) => o !== gone);
      if (!next.length) throw new Error('a day needs at least one moment; use --reset to go back to the routine');
    }
    // The routine itself is no override: `custom` then agrees with what `today` says.
    if (next !== current) await repo.setDayPlan(db, date, next.join() === routine.join() ? null : next);
    const stored = await repo.getDayPlan(db, date);
    const occasions = stored ?? routine;
    await saveOverrideFlags(db, date, flags.occasion ? parseMoments('--occasion', flags.occasion) : occasions, flags);
    return { date, occasions, custom: stored !== null, overrides: await repo.listMomentOverrides(db, date) };
  },

  async wore({ db, settings, flags, args, today }) {
    const ids = args.map(parseId);
    const date = flags.date ? parseDate(flags.date) : today;
    const moments = await dayMoments(db, settings, date);
    if (!flags.occasion && moments.length > 1) throw new Error(`which moment? this day has ${moments.join(', ')}: pass --occasion <one of ${moments.join(', ')}>`);
    const occasion = flags.occasion ? parseMoments('--occasion', flags.occasion)[0]! : moments[0]!;
    return logWear(db, settings, { date, today, occasion, item_ids: ids, liked: Boolean(flags.liked) });
  },

  async undo({ db, args }) {
    const target = args[0] ? await repo.getOutfit(db, parseId(args[0])) : await repo.latestOutfit(db);
    if (!target) throw new Error(args[0] ? `no outfit with id ${args[0]}` : 'nothing to undo');
    return { removed: await unlogWear(db, target.id) };
  },

  async reject({ db, args, today }) {
    if (args.length < 1 || args.length > 2) throw new Error('reject takes one id (not today) or two ids (don\'t pair these)');
    const [a, b] = args.map(parseId) as [number, number | undefined];
    await requireItem(db, a);
    if (b !== undefined) {
      if (b === a) throw new Error('reject needs two different ids');
      await requireItem(db, b);
    }
    const rejection = await repo.insertRejection(db, { item_a: a, item_b: b ?? null, rejected_on: today });
    if (b === undefined) await skipPiece(db, today, a);
    else await rejectPair(db, today, a, b);
    return rejection;
  },

  async like({ db, settings, args }) {
    const target = args[0] ? await repo.getOutfit(db, parseId(args[0])) : await repo.latestOutfit(db);
    if (!target) throw new Error(args[0] ? `no outfit with id ${args[0]}` : 'no outfits logged yet');
    const liked = await repo.setOutfitLiked(db, target.id, true);
    if (!target.liked) await likeWorn(db, liked, settings);
    return liked;
  },

  async feel({ db, args, today }) {
    const how = { cold: 'too_cold', warm: 'too_warm' }[args[0] ?? ''] as 'too_cold' | 'too_warm' | undefined;
    if (!how) throw new Error('usage: ootd feel cold | ootd feel warm');
    const offset = await feel(db, today, how);
    return { comfort_offset_c: offset, meaning: offset === 0 ? 'neutral' : offset > 0 ? `dressing you as if it were ${offset}°C colder` : `dressing you as if it were ${-offset}°C warmer` };
  },

  async taste({ db }) {
    const prefs = await loadPreferences(db);
    return { signals: prefs.signals, comfort_offset_c: prefs.comfort_offset_c, statements: explainPreferences(prefs) };
  },

  async 'laundry-done'({ db, args }) {
    const ids = args.length ? args.map(parseId) : undefined;
    return { reset: await repo.resetWash(db, ids) };
  },

  async retire({ db, args }) {
    const id = parseId(args[0]);
    await requireItem(db, id);
    return repo.updateItem(db, id, { status: 'retired' });
  },

  async delete({ db, photos, args }) {
    if (!args.length) throw new Error('delete needs at least one id');
    const ids = args.map(parseId);
    for (const id of ids) {
      const item = await requireItem(db, id);
      if (item.wear_count > 0) throw new Error(`${item.name} (${id}) has been worn ${item.wear_count} time(s); use ootd retire ${id} to keep its history. Nothing was deleted.`);
    }
    const deleted = [];
    for (const id of ids) {
      const item = await repo.deleteUnwornItem(db, id);
      if (!item) continue;
      if (item.photo_pathname) await photos.remove(item.photo_pathname).catch(() => {}); // an orphaned photo is harmless
      deleted.push(item);
    }
    return { deleted };
  },

  async history({ db, flags, today }) {
    return repo.listOutfits(db, { since: addDays(today, -days(flags.days, 30) + 1), until: today });
  },

  async report({ db, settings, flags, today }) {
    const windowDays = days(flags.days, settings.neglect_window_days);
    const [items, outfits] = await Promise.all([
      repo.listItems(db, { status: 'active' }),
      repo.listOutfits(db, { until: today }), // full history: "never worn" must mean never
    ]);
    return buildReport(items, outfits, today, settings, windowDays);
  },

  async settings({ db, settings, args }) {
    if (args.length === 0) return settings;
    const [sub, key, ...rest] = args;
    if (sub !== 'set' || !key || rest.length === 0) throw new Error('usage: ootd settings set <key> <json>');
    if (!(key in DEFAULT_SETTINGS)) throw new Error(`unknown setting ${key}; one of: ${Object.keys(DEFAULT_SETTINGS).join(', ')}`);
    const raw = rest.join(' ');
    let value: unknown;
    if (key === 'city') {
      const name = raw.startsWith('"') ? parseJson('city', raw) : raw;
      if (typeof name !== 'string' || !name.trim()) throw new Error('city must be a place name');
      value = await geocodeCity(name);
    } else {
      value = parseSettingValue(key, parseJson(key, raw), settings);
    }
    await repo.setSetting(db, key, value);
    return mergeSettings(await repo.getStoredSettings(db));
  },
};

export async function main(argv: string[]): Promise<number> {
  let pretty = argv.includes('--pretty');
  const print = (value: unknown) => process.stdout.write(`${JSON.stringify(value, null, pretty ? 2 : undefined)}\n`);
  let db: Db | undefined;
  try {
    const [command, ...rest] = argv;
    const { values: flags, positionals: args } = parseArgs({ args: rest, options: OPTIONS, allowPositionals: true });
    pretty = Boolean(flags.pretty);
    if (!command || command === '--help' || command === '-h' || flags.help) {
      process.stdout.write(`${HELP}\n`);
      return 0;
    }
    if (command === '--version' || command === '-v') {
      const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
      process.stdout.write(`${pkg.version}\n`);
      return 0;
    }
    const run = commands[command];
    if (!run) throw new Error(`unknown command "${command}"; run ootd --help`);
    loadEnv();
    db = await openDb();
    const photos = openPhotoStore();
    const settings = command === 'init' ? DEFAULT_SETTINGS : mergeSettings(await repo.getStoredSettings(db));
    print(await run({ db, photos, settings, flags, args, today: todayIn(settings.city?.timezone) }));
    return 0;
  } catch (err) {
    let message = err instanceof Error ? err.message : String(err);
    if (/relation "?\w+"? does not exist/.test(message)) message = 'no wardrobe database yet: run ootd init first';
    print({ error: message });
    return 1;
  } finally {
    await db?.close();
  }
}

// Run only when executed directly (realpath: npm installs bins as symlinks), so tests can import main().
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
