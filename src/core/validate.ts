import { CATEGORIES, PATTERNS, SEASONS, WEEKDAYS } from '../types.ts';
import type { ItemPatch, NewItem, OccasionDef, Settings, Swatch } from '../types.ts';

// Agent-supplied JSON is a trust boundary: reject anything malformed with a message the agent can act on.

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function oneOf<T extends string>(field: string, v: unknown, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new Error(`${field} must be one of: ${allowed.join(', ')}`);
  return v as T;
}

function scale(field: string, v: unknown): number {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 5) throw new Error(`${field} must be an integer from 1 to 5`);
  return v as number;
}

function text(field: string, v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${field} must be a non-empty string`);
  return v.trim();
}

function strings(field: string, v: unknown, { nonEmpty }: { nonEmpty: boolean }): string[] {
  if (!Array.isArray(v) || v.some((s) => typeof s !== 'string' || !s.trim())) throw new Error(`${field} must be an array of strings`);
  if (nonEmpty && v.length === 0) throw new Error(`${field} must not be empty`);
  return v.map((s: string) => s.trim().toLowerCase());
}

const FIELDS = ['name', 'category', 'subcategory', 'colors', 'palette', 'pattern', 'formality', 'warmth', 'seasons', 'wears_before_wash', 'notes'];

function palette(v: unknown): Swatch[] {
  if (!Array.isArray(v)) throw new Error('palette must be an array of swatches');
  return v.map((s, n) => {
    const at = `palette[${n}]`;
    if (!isObj(s)) throw new Error(`${at} must be an object`);
    if (typeof s.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.hex)) throw new Error(`${at}.hex must look like #1f3a5f`);
    const okl = s.oklch;
    if (!Array.isArray(okl) || okl.length !== 3 || okl.some((x) => typeof x !== 'number' || !Number.isFinite(x))) throw new Error(`${at}.oklch must be [l, c, h]`);
    if (typeof s.share !== 'number' || s.share < 0 || s.share > 1) throw new Error(`${at}.share must be between 0 and 1`);
    if (typeof s.neutral !== 'boolean') throw new Error(`${at}.neutral must be true or false`);
    return { hex: s.hex.toLowerCase(), name: text(`${at}.name`, s.name).toLowerCase(), family: text(`${at}.family`, s.family).toLowerCase(), neutral: s.neutral, share: s.share, oklch: okl as [number, number, number] };
  });
}

function parseFields(raw: Record<string, unknown>, extra: string[]): ItemPatch {
  const unknown = Object.keys(raw).filter((k) => !FIELDS.includes(k) && !extra.includes(k));
  if (unknown.length) throw new Error(`unknown field(s): ${unknown.join(', ')}`);
  const out: ItemPatch = {};
  if ('name' in raw) out.name = text('name', raw.name);
  if ('category' in raw) out.category = oneOf('category', raw.category, CATEGORIES);
  if ('subcategory' in raw) out.subcategory = text('subcategory', raw.subcategory).toLowerCase();
  if ('colors' in raw) out.colors = strings('colors', raw.colors, { nonEmpty: true });
  if ('palette' in raw) out.palette = palette(raw.palette);
  if ('pattern' in raw) out.pattern = oneOf('pattern', raw.pattern, PATTERNS);
  if ('formality' in raw) out.formality = scale('formality', raw.formality);
  if ('warmth' in raw) out.warmth = scale('warmth', raw.warmth);
  if ('seasons' in raw) {
    const seasons = strings('seasons', raw.seasons, { nonEmpty: false });
    seasons.forEach((s) => oneOf('seasons[]', s, SEASONS));
    out.seasons = seasons as NewItem['seasons'];
  }
  if ('wears_before_wash' in raw) {
    const w = raw.wears_before_wash;
    if (w !== null && (!Number.isInteger(w) || (w as number) < 1)) throw new Error('wears_before_wash must be a positive integer or null (never washed)');
    out.wears_before_wash = w as number | null;
  }
  if ('notes' in raw) {
    if (raw.notes !== null && typeof raw.notes !== 'string') throw new Error('notes must be a string or null');
    out.notes = raw.notes as string | null;
  }
  if ('status' in raw) out.status = oneOf('status', raw.status, ['active', 'retired'] as const);
  if ('wears_since_wash' in raw) {
    if (!Number.isInteger(raw.wears_since_wash) || (raw.wears_since_wash as number) < 0) throw new Error('wears_since_wash must be a non-negative integer');
    out.wears_since_wash = raw.wears_since_wash as number;
  }
  return out;
}

/** `colorsOptional`: a photo is coming, so the colors can be measured from it instead. */
export function parseNewItem(raw: unknown, { colorsOptional = false } = {}): NewItem {
  if (!isObj(raw)) throw new Error('--data must be a JSON object');
  for (const f of ['name', 'category', 'subcategory', 'formality', 'warmth', ...(colorsOptional ? [] : ['colors'])]) {
    if (!(f in raw)) throw new Error(`missing required field: ${f}`);
  }
  return parseFields(raw, []) as NewItem;
}

export function parseItemPatch(raw: unknown): ItemPatch {
  if (!isObj(raw)) throw new Error('--data must be a JSON object');
  return parseFields(raw, ['status', 'wears_since_wash']);
}

export function parseJson(flag: string, value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${flag} is not valid JSON`);
  }
}

export function parseId(value: string | undefined): number {
  if (!value || !/^\d+$/.test(value)) throw new Error(`expected a numeric id, got ${JSON.stringify(value ?? '')}`);
  return Number(value);
}

export function parseDate(value: string): string {
  const d = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new Error(`--date must be a real date in YYYY-MM-DD form, got ${JSON.stringify(value)}`);
  }
  return value;
}

export const MAX_MOMENTS = 4;

/** A day's moments: one occasion name or a list of them, e.g. "office" or ["gym", "office", "dinner"]. */
export function parseMoments(field: string, value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  const moments = list.map((m, n) => text(Array.isArray(value) ? `${field}[${n}]` : field, m).toLowerCase());
  if (moments.length === 0) throw new Error(`${field} needs at least one moment`);
  if (moments.length > MAX_MOMENTS) throw new Error(`${field} has more than ${MAX_MOMENTS} moments`);
  const twice = moments.find((m, n) => moments.indexOf(m) !== n);
  if (twice) throw new Error(`${field} lists ${twice} twice: a day can't hold the same occasion twice`);
  return moments;
}

const int = (key: string, v: unknown, min: number, max: number) => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new Error(`${key} must be a whole number from ${min} to ${max}`);
  return v as number;
};

/**
 * Validates `ootd settings set <key> <value>` (city is handled separately: it's geocoded).
 * Record-shaped settings merge into the current value, so setting one weekday keeps the others.
 */
export function parseSettingValue(key: string, value: unknown, current: Settings): unknown {
  switch (key) {
    case 'repeat_window_days':
    case 'neglect_window_days':
      return int(key, value, 1, 365);
    case 'rain_outerwear_threshold':
      return int(key, value, 0, 100);
    case 'routine': {
      if (!isObj(value)) throw new Error('routine must be an object like {"mon":["gym","office"],"sat":"casual"}');
      const days = Object.entries(value).map(([day, moments]) => [oneOf('routine day', day, WEEKDAYS), parseMoments(`routine.${day}`, moments)]);
      return { ...current.routine, ...Object.fromEntries(days) };
    }
    case 'occasions': {
      if (!isObj(value)) throw new Error('occasions must be an object like {"wedding":{"min":4,"max":5}}');
      const out: Settings['occasions'] = {};
      for (const [name, range] of Object.entries(value)) {
        if (!isObj(range)) throw new Error(`occasions.${name} must be {"min":n,"max":n}`);
        const min = int(`occasions.${name}.min`, range.min, 1, 5);
        const max = int(`occasions.${name}.max`, range.max, 1, 5);
        if (min > max) throw new Error(`occasions.${name}: min is above max`);
        const def: OccasionDef = { min, max };
        for (const flag of ['active', 'evening'] as const) {
          if (range[flag] === undefined) continue;
          if (typeof range[flag] !== 'boolean') throw new Error(`occasions.${name}.${flag} must be true or false`);
          def[flag] = range[flag];
        }
        const key = text('occasion name', name).toLowerCase();
        // Setting a range keeps the occasion's flags (gym stays active) unless they are given.
        out[key] = { ...(Object.hasOwn(current.occasions, key) ? current.occasions[key] : {}), ...def };
      }
      return { ...current.occasions, ...out };
    }
    case 'wash_defaults': {
      if (!isObj(value)) throw new Error('wash_defaults must be an object like {"jeans":6,"belt":null}');
      const out: Settings['wash_defaults'] = {};
      for (const [name, wears] of Object.entries(value)) {
        out[text('wash_defaults key', name).toLowerCase()] = wears === null ? null : int(`wash_defaults.${name}`, wears, 1, 100);
      }
      return { ...current.wash_defaults, ...out };
    }
    case 'warmth_bands': {
      if (!Array.isArray(value) || value.length === 0) throw new Error('warmth_bands must be a non-empty array');
      return value.map((band, n) => {
        const at = `warmth_bands[${n}]`;
        if (!isObj(band) || typeof band.max_temp_c !== 'number' || !Number.isFinite(band.max_temp_c)) throw new Error(`${at}.max_temp_c must be a number`);
        const w = band.warmth;
        if (!Array.isArray(w) || w.length !== 2) throw new Error(`${at}.warmth must be [min, max]`);
        const lo = int(`${at}.warmth[0]`, w[0], 1, 5);
        const hi = int(`${at}.warmth[1]`, w[1], 1, 5);
        if (lo > hi) throw new Error(`${at}.warmth: min is above max`);
        if (typeof band.outerwear !== 'boolean') throw new Error(`${at}.outerwear must be true or false`);
        return { max_temp_c: band.max_temp_c, warmth: [lo, hi], outerwear: band.outerwear };
      });
    }
    default:
      throw new Error(`unknown setting ${key}`);
  }
}
