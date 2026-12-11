import type { Item, Swatch } from '@ootd/types.ts';
// Relative rather than @ootd/ so `node --test` can load this file too (the alias only exists for tsc and Next).
import { oklabToOklch, oklchToHex, oklchToOklab, swatchFromHex, swatchFromName } from '../../src/core/color.ts';

// A color name the engine doesn't know ("heather", "multi") still gets a tile: a quiet greige, family 'other'.
const UNKNOWN_HEX = '#a7a29a';

function estimate(name: string, share: number): Swatch {
  const key = name.trim().toLowerCase();
  return swatchFromName(key, share) ?? { ...swatchFromHex(UNKNOWN_HEX, share), name: key, family: 'other', neutral: true };
}

/** The measured palette when there is one; otherwise an estimate from the item's color names (main color weighted). */
export function swatchesFor(item: Pick<Item, 'palette' | 'colors'>): { swatches: Swatch[]; measured: boolean } {
  if (item.palette?.length) return { swatches: item.palette, measured: true };
  const names = item.colors.length ? item.colors : ['unknown'];
  const shares = names.length === 1 ? [1] : names.map((_, n) => (n === 0 ? 0.6 : 0.4 / (names.length - 1)));
  return { swatches: names.map((c, n) => estimate(c, shares[n]!)), measured: false };
}

/** Relative luminance (sRGB), for picking legible ink on top of a garment color. */
export function isLight(hex: string): boolean {
  const n = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(n)) return true;
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.3;
}

// ---- the closet's colors, for Insights ----

export interface ColorGroup {
  name: string; // fashion color name, e.g. 'navy'
  family: string;
  neutral: boolean;
  hex: string; // the group's mean color
  oklch: [number, number, number];
  ids: number[]; // items whose main color this is
}

export interface FamilyShare {
  family: string;
  hex: string; // the family's most common color in this closet
  count: number;
}

export interface ClosetColors {
  groups: ColorGroup[]; // most items first
  families: FamilyShare[]; // largest first, at most `maxFamilies` (the tail folds into 'other')
  read: string; // one line, e.g. "Mostly neutrals with blue and earth accents, so it's easy to mix."
}

const and = (words: string[]) => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** Groups items by their main color's name (mean color per group) and reads the closet's palette in one line. */
export function closetColors(items: { id: number; main: Swatch }[], maxFamilies = 6): ClosetColors {
  const byName = new Map<string, { s: Swatch; ids: number[]; lab: [number, number, number] }>();
  for (const { id, main } of items) {
    const lab = oklchToOklab(main.oklch);
    const g = byName.get(main.name);
    if (!g) byName.set(main.name, { s: main, ids: [id], lab });
    else {
      g.ids.push(id);
      g.lab = g.lab.map((v, n) => v + lab[n]!) as [number, number, number];
    }
  }
  const groups = [...byName.values()]
    .map(({ s, ids, lab }) => {
      const oklch = oklabToOklch(lab.map((v) => v / ids.length) as [number, number, number]);
      return { name: s.name, family: s.family, neutral: s.neutral, hex: oklchToHex(oklch), oklch, ids };
    })
    .sort((a, b) => b.ids.length - a.ids.length || a.name.localeCompare(b.name));

  const byFamily = new Map<string, FamilyShare>();
  for (const g of groups) {
    const f = byFamily.get(g.family);
    if (f) f.count += g.ids.length;
    else byFamily.set(g.family, { family: g.family, hex: g.hex, count: g.ids.length }); // groups are sorted, so the first is the most common
  }
  const ranked = [...byFamily.values()].sort((a, b) => b.count - a.count);
  const families = ranked.length > maxFamilies ? [...ranked.slice(0, maxFamilies - 1)] : ranked;
  const tail = ranked.slice(families.length).reduce((n, f) => n + f.count, 0);
  if (tail) {
    const other = families.find((f) => f.family === 'other');
    if (other) other.count += tail;
    else families.push({ family: 'other', hex: UNKNOWN_HEX, count: tail });
  }

  return { groups, families, read: readPalette(items.map((i) => i.main), ranked) };
}

function readPalette(mains: Swatch[], families: FamilyShare[]): string {
  if (mains.length === 0) return '';
  // Fashion neutrals (navy, denim, olive and browns included) are what make pieces easy to combine.
  const neutralShare = mains.filter((s) => s.neutral).length / mains.length;
  const colors = families.filter((f) => f.family !== 'neutral' && f.family !== 'other').slice(0, 2).map((f) => f.family);
  if (colors.length === 0) return 'All neutrals: everything goes with everything.';
  if (neutralShare >= 0.6) return `Mostly neutrals with ${and(colors)} accents, so it’s easy to mix.`;
  if (neutralShare >= 0.35) return `A mix of neutrals and color, led by ${and(colors)}.`;
  return `Mostly color, led by ${and(colors)}. A few more neutrals would make it easier to mix.`;
}
