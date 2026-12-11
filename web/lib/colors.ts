import type { Item, Swatch } from '@ootd/types.ts';

// Estimates for items without a measured palette (no photo yet, or added before palettes existed).
// shortcut: a small fixed list of common garment color names; once every item has a photo palette this only covers stragglers.
const NAMED: Record<string, [hex: string, family: string, neutral: boolean]> = {
  white: ['#f4f2ec', 'neutral', true],
  'off-white': ['#ece6d8', 'neutral', true],
  ivory: ['#efe8d6', 'neutral', true],
  cream: ['#ebe1c9', 'neutral', true],
  ecru: ['#ddd3b8', 'neutral', true],
  black: ['#1c1c1d', 'neutral', true],
  grey: ['#8d8c8a', 'neutral', true],
  gray: ['#8d8c8a', 'neutral', true],
  'light grey': ['#bdbcb8', 'neutral', true],
  charcoal: ['#3b3c3f', 'neutral', true],
  silver: ['#b9bcc0', 'neutral', true],
  gold: ['#b8943f', 'yellow', false],
  navy: ['#1f2b45', 'blue', true],
  indigo: ['#2c3a5c', 'blue', true],
  denim: ['#4a6283', 'blue', true],
  blue: ['#3d6aa8', 'blue', false],
  'light blue': ['#a9c3df', 'blue', false],
  'sky blue': ['#8fb8de', 'blue', false],
  cobalt: ['#2a4fa0', 'blue', false],
  teal: ['#24686b', 'green', false],
  green: ['#3f7a4b', 'green', false],
  olive: ['#5f6236', 'green', true],
  khaki: ['#b2a57e', 'earth', true],
  sage: ['#a3ae92', 'green', false],
  'forest green': ['#2c4a33', 'green', false],
  mint: ['#b5dcc4', 'green', false],
  beige: ['#d6c6a8', 'earth', true],
  sand: ['#cdb991', 'earth', true],
  stone: ['#b9b2a3', 'neutral', true],
  taupe: ['#8b7d6e', 'earth', true],
  camel: ['#b7894f', 'earth', true],
  tan: ['#bf9a6a', 'earth', true],
  brown: ['#5c3d2a', 'earth', true],
  chocolate: ['#3f2a20', 'earth', true],
  cognac: ['#8e4a23', 'earth', true],
  rust: ['#9c4a26', 'orange', false],
  terracotta: ['#b2593a', 'orange', false],
  orange: ['#d9762f', 'orange', false],
  mustard: ['#c49a2c', 'yellow', false],
  yellow: ['#e3c547', 'yellow', false],
  red: ['#b3302f', 'red', false],
  burgundy: ['#5e1f2a', 'red', false],
  wine: ['#5a1e2c', 'red', false],
  maroon: ['#5a1f22', 'red', false],
  pink: ['#e3a6b5', 'pink', false],
  blush: ['#e8c2bf', 'pink', false],
  coral: ['#e27a68', 'pink', false],
  fuchsia: ['#b8336a', 'pink', false],
  lavender: ['#b7a8d4', 'purple', false],
  lilac: ['#c4a9cf', 'purple', false],
  purple: ['#5e3f7d', 'purple', false],
  plum: ['#5b2f4e', 'purple', false],
};

const UNKNOWN: [string, string, boolean] = ['#a7a29a', 'other', true];

function estimate(name: string, share: number): Swatch {
  const key = name.trim().toLowerCase();
  // "dark wash", "light grey melange": fall back to the last word we know.
  const [hex, family, neutral] = NAMED[key] ?? key.split(/\s+/).reverse().map((w) => NAMED[w]).find(Boolean) ?? UNKNOWN;
  return { hex, name: key, family, neutral, share, oklch: [0, 0, 0] };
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
