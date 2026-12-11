import { CATEGORIES, PATTERNS, SEASONS } from '../types.ts';
import type { ItemPatch, NewItem } from '../types.ts';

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

const FIELDS = ['name', 'category', 'subcategory', 'colors', 'pattern', 'formality', 'warmth', 'seasons', 'wears_before_wash', 'notes'];

function parseFields(raw: Record<string, unknown>, extra: string[]): ItemPatch {
  const unknown = Object.keys(raw).filter((k) => !FIELDS.includes(k) && !extra.includes(k));
  if (unknown.length) throw new Error(`unknown field(s): ${unknown.join(', ')}`);
  const out: ItemPatch = {};
  if ('name' in raw) out.name = text('name', raw.name);
  if ('category' in raw) out.category = oneOf('category', raw.category, CATEGORIES);
  if ('subcategory' in raw) out.subcategory = text('subcategory', raw.subcategory).toLowerCase();
  if ('colors' in raw) out.colors = strings('colors', raw.colors, { nonEmpty: true });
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

export function parseNewItem(raw: unknown): NewItem {
  if (!isObj(raw)) throw new Error('--data must be a JSON object');
  for (const f of ['name', 'category', 'subcategory', 'colors', 'formality', 'warmth']) {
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
