// Garment color measurement and outfit color harmony. Pure TypeScript, no I/O, no Node APIs:
// runs the same in the CLI and in the browser. All color math is in OKLab / OKLCh (Björn Ottosson).
import type { Swatch } from '../types.ts';

export type Rgb = [number, number, number]; // sRGB 0..255
export type Lab = [number, number, number]; // OKLab
export type Lch = [number, number, number]; // OKLCh: L 0..1, C 0..~0.37, h degrees 0..360

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round = (x: number, digits: number) => Number(x.toFixed(digits));
const DEG = Math.PI / 180;

// ---- conversions ----

export function hexToRgb(hex: string): Rgb {
  const h = hex.trim().replace(/^#/, '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`Bad hex color: ${hex}`);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (l: number) => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);
const LINEAR = Float64Array.from({ length: 256 }, (_, i) => toLinear(i));
const lin = (c: number) => (Number.isInteger(c) && c >= 0 && c <= 255 ? LINEAR[c]! : toLinear(c));

function linearToOklab(r: number, g: number, b: number): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear([L, a, b]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** sRGB 0..255 → OKLab. */
export function rgbToOklab(r: number, g: number, b: number): Lab {
  return linearToOklab(lin(r), lin(g), lin(b));
}

export function oklabToOklch([L, a, b]: Lab): Lch {
  const C = Math.hypot(a, b);
  const h = C < 1e-4 ? 0 : (Math.atan2(b, a) / DEG + 360) % 360; // hue is noise on greys
  return [L, C, h];
}

export function oklchToOklab([L, C, h]: Lch): Lab {
  return [L, C * Math.cos(h * DEG), C * Math.sin(h * DEG)];
}

/** OKLCh → '#rrggbb', keeping lightness and hue and reducing chroma until the color fits sRGB. */
export function oklchToHex([L, C, h]: Lch): string {
  const l = clamp(L, 0, 1);
  const at = (c: number) => oklabToLinear(oklchToOklab([l, c, h]));
  const fits = (rgb: Rgb) => rgb.every((v) => v >= -1e-5 && v <= 1 + 1e-5);
  let rgb = at(C);
  if (!fits(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fits(at(mid))) lo = mid;
      else hi = mid;
    }
    rgb = at(lo);
  }
  return rgbToHex(...(rgb.map((v) => fromLinear(clamp(v, 0, 1))) as Rgb));
}

/** Euclidean distance in OKLab (~0.02 is a just-noticeable difference). */
export function deltaE(a: Lab, b: Lab): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

// ---- named fashion palette ----

export interface NamedColor {
  name: string;
  hex: string;
  family: string;
  neutral: boolean;
}

const named = (family: string, neutral: boolean, entries: [string, string][]): NamedColor[] =>
  entries.map(([name, hex]) => ({ name, hex, family, neutral }));

/** Colors people actually use for clothes. `neutral` follows fashion convention (navy, denim, olive and browns anchor outfits), not just chroma. */
export const NAMED_COLORS: readonly NamedColor[] = [
  ...named('neutral', true, [
    ['black', '#1a1a1a'],
    ['charcoal', '#37393c'],
    ['dark grey', '#56585b'],
    ['grey', '#8a8b8d'],
    ['light grey', '#c3c4c5'],
    ['silver', '#b4b9c0'],
    ['white', '#fafafa'],
    ['off-white', '#efece3'],
    ['ivory', '#f3eed9'],
    ['cream', '#ede1c4'],
    ['beige', '#d6c5a6'],
    ['sand', '#c6b28c'],
    ['stone', '#a9a395'],
  ]),
  ...named('earth', true, [
    ['taupe', '#8a7e71'],
    ['khaki', '#b1a074'],
    ['camel', '#c0996a'],
    ['tan', '#a67a50'],
    ['cognac', '#994e24'],
    ['brown', '#6c4930'],
    ['chocolate', '#44291c'],
  ]),
  ...named('green', true, [
    ['olive', '#6a6a36'],
    ['army green', '#4e5431'],
  ]),
  ...named('green', false, [
    ['sage', '#9eaf8e'],
    ['mint', '#a8dbbf'],
    ['green', '#3c8a46'],
    ['forest green', '#24472f'],
    ['emerald', '#0f8559'],
  ]),
  ...named('teal', false, [
    ['teal', '#107b7c'],
    ['turquoise', '#3cc1bf'],
  ]),
  ...named('blue', false, [
    ['sky blue', '#85bbe6'],
    ['light blue', '#abc6e2'],
    ['blue', '#2f5ea8'],
    ['cobalt', '#1d4cb0'],
    ['royal blue', '#3356d1'],
  ]),
  ...named('blue', true, [
    ['denim', '#6582a9'],
    ['indigo', '#2f4067'],
    ['navy', '#222d48'],
    ['midnight', '#131725'],
  ]),
  ...named('purple', false, [
    ['lavender', '#b5a6d8'],
    ['lilac', '#c8a4cb'],
    ['purple', '#6b3f98'],
    ['plum', '#5d2b4e'],
  ]),
  ...named('red', false, [
    ['burgundy', '#6a1f2d'],
    ['wine', '#6e2840'],
    ['maroon', '#5a1d1e'],
    ['red', '#c42b2f'],
    ['crimson', '#a3172f'],
  ]),
  ...named('orange', false, [
    ['coral', '#ef806a'],
    ['salmon', '#f09d85'],
    ['rust', '#a3472a'],
    ['terracotta', '#c1643f'],
    ['orange', '#e8762b'],
    ['peach', '#f4c3a1'],
  ]),
  ...named('yellow', false, [
    ['mustard', '#cd9e2c'],
    ['yellow', '#f0cf3a'],
    ['butter', '#f3e3a2'],
    ['gold', '#c7a44a'],
  ]),
  ...named('pink', false, [
    ['blush', '#edc5c0'],
    ['dusty pink', '#d1a2a4'],
    ['pink', '#f1a3bc'],
    ['hot pink', '#ef559a'],
    ['fuchsia', '#c7247f'],
    ['mauve', '#ad7f91'],
  ]),
];

const NAMED_LCH = NAMED_COLORS.map((c) => oklabToOklch(rgbToOklab(...hexToRgb(c.hex))));

// Weighted OKLCh distance for naming. Hue and chroma count more than lightness, so a dark navy
// (a little blue at low L) stays navy instead of black, and faded denim (muted blue) stays denim
// instead of sliding to light blue or grey.
const NAME_WEIGHTS = { L: 1, C: 2, H: 2.2 };
function nameDistance(p: Lch, q: Lch): number {
  const dH = 2 * Math.sqrt(p[1] * q[1]) * Math.sin(((p[2] - q[2]) * DEG) / 2);
  return (NAME_WEIGHTS.L * (p[0] - q[0])) ** 2 + (NAME_WEIGHTS.C * (p[1] - q[1])) ** 2 + (NAME_WEIGHTS.H * dH) ** 2;
}

/** Nearest fashion color name for a hex string or an OKLab triple. */
export function nameColor(input: string | Lab): { name: string; family: string; neutral: boolean } {
  const lch = oklabToOklch(typeof input === 'string' ? rgbToOklab(...hexToRgb(input)) : input);
  let best = 0;
  let bestD = Infinity;
  NAMED_LCH.forEach((q, i) => {
    const d = nameDistance(lch, q);
    if (d < bestD) [best, bestD] = [i, d];
  });
  const { name, family, neutral } = NAMED_COLORS[best]!;
  return { name, family, neutral };
}

const SYNONYMS: Record<string, string> = {
  jean: 'denim',
  jeans: 'denim',
  chambray: 'denim',
  'light wash': 'denim',
  'dark wash': 'indigo',
  'dark denim': 'indigo',
  'mid blue': 'blue',
  'dark blue': 'navy',
  'navy blue': 'navy',
  'baby blue': 'light blue',
  'powder blue': 'light blue',
  'dark green': 'forest green',
  'light green': 'mint',
  army: 'army green',
  khakis: 'khaki',
  bordeaux: 'burgundy',
  oxblood: 'burgundy',
  violet: 'purple',
  magenta: 'fuchsia',
  'light pink': 'blush',
  nude: 'beige',
  oatmeal: 'beige',
  ecru: 'off-white',
  eggshell: 'off-white',
  'off white': 'off-white',
  offwhite: 'off-white',
  champagne: 'cream',
  brick: 'rust',
  ochre: 'mustard',
};
const BY_NAME = new Map(NAMED_COLORS.map((c) => [c.name, c]));

function lookupName(raw: string): NamedColor | undefined {
  const key = raw.trim().toLowerCase().replace(/gray/g, 'grey').replace(/\s+/g, ' ');
  const exact = (k: string) => BY_NAME.get(k) ?? BY_NAME.get(SYNONYMS[k] ?? '');
  const words = key.split(' ');
  // "olive green" → olive, "heather grey" → grey, "dark navy" → navy.
  return exact(key) ?? exact(words[0] ?? '') ?? exact(words.at(-1) ?? '');
}

function swatchFromLab(lab: Lab, share: number): Swatch {
  const lch = oklabToOklch(lab);
  const hex = oklchToHex(lch);
  const [L, C, h] = oklabToOklch(rgbToOklab(...hexToRgb(hex))); // describe the hex we report, not the unrounded mean
  return { hex, ...nameColor(lab), share: round(share, 3), oklch: [round(L, 4), round(C, 4), round(h, 1)] };
}

/** A swatch for an item labeled by color name only (no photo). Case-insensitive; "gray" → grey, "jeans" → denim. */
export function swatchFromName(name: string, share = 1): Swatch | null {
  const c = lookupName(name);
  if (!c) return null;
  const [L, C, h] = oklabToOklch(rgbToOklab(...hexToRgb(c.hex)));
  return { hex: c.hex, name: c.name, family: c.family, neutral: c.neutral, share, oklch: [round(L, 4), round(C, 4), round(h, 1)] };
}

/** A swatch from a picked color (eyedropper / color input). */
export function swatchFromRgb(r: number, g: number, b: number, share = 1): Swatch {
  return swatchFromLab(rgbToOklab(r, g, b), share);
}

export function swatchFromHex(hex: string, share = 1): Swatch {
  return swatchFromRgb(...hexToRgb(hex), share);
}

// ---- white balance ----

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function gainsFromLinear(ref: Rgb): Rgb {
  const Y = luminance(ref);
  if (Y <= 1e-6) return [1, 1, 1];
  return ref.map((c) => clamp(c > 0 ? Y / c : 2, 0.5, 2)) as Rgb;
}

/** Von Kries gains in linear RGB that turn `ref` (a white/grey thing in the photo, sRGB 0..255) into a neutral grey of the same luminance. Clamped to 0.5..2. */
export function whiteBalanceGains(ref: Rgb): Rgb {
  return gainsFromLinear(ref.map(lin) as Rgb);
}

// ---- palette extraction ----

// Canvas ImageData has no `channels`: pass { data: id.data, width: id.width, height: id.height, channels: 4 }.
export interface RawImage {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  channels: 3 | 4;
}

export interface PaletteResult {
  palette: Swatch[];
  background: Swatch | null;
  calibration: 'manual' | 'background' | 'none';
  coverage: number; // fraction of sampled pixels kept as garment
}

const MAX_SAMPLES = 15_000;
const BORDER = 0.06; // outer band of each side used to estimate the background
const BG_RADIUS = 0.06; // border pixels this close (L at half weight) to the mode are background
const BG_MIN_SHARE = 0.45; // ...and the background must hold this much of the border
const AUTO_WB = { minL: 0.75, maxC: 0.09 }; // a background this light and grey is a white sheet/floor: use it as the white reference
const CENTER_SIGMA = 0.35; // Gaussian center weight, in image widths/heights
const K = 6;
const MERGE_DIST = 0.045;
const MIN_SHARE = 0.06;
const MIN_COVERAGE = 0.02; // less garment than this after removing the background → there was no background

// Background distance: lightness at half weight so shadows on a sheet still count as sheet.
const bgDist = (p: Lab, q: Lab) => Math.hypot(0.5 * (p[0] - q[0]), p[1] - q[1], p[2] - q[2]);
const dist2 = (p: Lab, q: Lab) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

function meanLab(labs: Lab[], idx: number[], w?: number[]): Lab {
  const m: Lab = [0, 0, 0];
  let total = 0;
  for (const i of idx) {
    const wi = w ? w[i]! : 1;
    m[0] += labs[i]![0] * wi;
    m[1] += labs[i]![1] * wi;
    m[2] += labs[i]![2] * wi;
    total += wi;
  }
  return total > 0 ? [m[0] / total, m[1] / total, m[2] / total] : m;
}

/** Densest color of the border band (mode, then mean-shift); null if it isn't dominant enough to be a plain background. */
function findBackground(labs: Lab[], border: number[]): number[] | null {
  if (border.length === 0) return null;
  const stride = Math.ceil(border.length / 800);
  const probe = border.filter((_, j) => j % stride === 0);
  let center: Lab = labs[probe[0]!]!;
  let bestCount = -1;
  for (const i of probe) {
    let count = 0;
    for (const j of probe) if (bgDist(labs[i]!, labs[j]!) < BG_RADIUS) count++;
    if (count > bestCount) [bestCount, center] = [count, labs[i]!];
  }
  let members: number[] = [];
  for (let round = 0; round < 3; round++) {
    members = border.filter((i) => bgDist(labs[i]!, center) < BG_RADIUS);
    center = meanLab(labs, members);
  }
  return members.length >= BG_MIN_SHARE * border.length ? members : null;
}

/** Small seeded PRNG (mulberry32) so clustering is reproducible. */
function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Cluster {
  center: Lab;
  members: number[];
  weight: number;
}

/** Weighted k-means++ in OKLab over the points listed in `idx`. */
function kmeans(labs: Lab[], w: number[], idx: number[], k: number): Cluster[] {
  const rand = prng(0x00dd);
  const pick = (score: (i: number) => number) => {
    let total = 0;
    for (const i of idx) total += score(i);
    if (total <= 1e-12) return -1;
    let r = rand() * total;
    for (const i of idx) if ((r -= score(i)) <= 0) return i;
    return idx.at(-1)!;
  };
  const centers: Lab[] = [labs[pick((i) => w[i]!)]!];
  const d2 = new Map(idx.map((i) => [i, dist2(labs[i]!, centers[0]!)]));
  while (centers.length < k) {
    const next = pick((i) => w[i]! * d2.get(i)!);
    if (next < 0) break; // fewer distinct colors than k
    centers.push(labs[next]!);
    for (const i of idx) d2.set(i, Math.min(d2.get(i)!, dist2(labs[i]!, labs[next]!)));
  }

  let assign = new Map<number, number>();
  for (let iter = 0; iter < 25; iter++) {
    const nextAssign = new Map<number, number>();
    let changed = false;
    for (const i of idx) {
      let best = 0;
      let bestD = Infinity;
      centers.forEach((c, j) => {
        const d = dist2(labs[i]!, c);
        if (d < bestD) [best, bestD] = [j, d];
      });
      nextAssign.set(i, best);
      if (assign.get(i) !== best) changed = true;
    }
    assign = nextAssign;
    const groups = centers.map(() => [] as number[]);
    for (const i of idx) groups[assign.get(i)!]!.push(i);
    centers.splice(0, centers.length, ...groups.map((g, j) => (g.length ? meanLab(labs, g, w) : centers[j]!)));
    if (!changed) break;
  }
  const groups = centers.map(() => [] as number[]);
  for (const i of idx) groups[assign.get(i)!]!.push(i);
  return groups
    .filter((g) => g.length > 0)
    .map((members) => ({ center: meanLab(labs, members, w), members, weight: members.reduce((s, i) => s + w[i]!, 0) }));
}

// Shading scales an OKLab color toward black (L, a, b shrink together), so two clusters of the same
// fabric under different light have the same chroma *relative to lightness*. Compare that, plus a
// down-weighted lightness gap. A much smaller cluster (a highlight or a deep fold) merges more readily.
function mergeDistance(p: Cluster, q: Cluster): number {
  const [Lp, ap, bp] = p.center;
  const [Lq, aq, bq] = q.center;
  const sp = Math.max(Lp, 0.15);
  const sq = Math.max(Lq, 0.15);
  const chroma = Math.hypot(ap / sp - aq / sq, bp / sp - bq / sq) * ((Lp + Lq) / 2);
  const minor = Math.min(p.weight, q.weight) < 0.3 * Math.max(p.weight, q.weight);
  return Math.hypot((minor ? 0.12 : 0.25) * (Lp - Lq), chroma);
}

function mergeShading(clusters: Cluster[], labs: Lab[], w: number[]): Cluster[] {
  const cs = [...clusters];
  for (;;) {
    let best: [number, number] | null = null;
    let bestD = MERGE_DIST;
    for (let i = 0; i < cs.length; i++)
      for (let j = i + 1; j < cs.length; j++) {
        const d = mergeDistance(cs[i]!, cs[j]!);
        if (d < bestD) [best, bestD] = [[i, j], d];
      }
    if (!best) return cs;
    const [i, j] = best;
    const members = [...cs[i]!.members, ...cs[j]!.members];
    cs[i] = { center: meanLab(labs, members, w), members, weight: cs[i]!.weight + cs[j]!.weight };
    cs.splice(j, 1);
  }
}

/** Weighted mean of the cluster's middle half by lightness: the fabric's color without its shadows and highlights. */
function midLightness(c: Cluster, labs: Lab[], w: number[]): Lab {
  const sorted = c.members.toSorted((a, b) => labs[a]![0] - labs[b]![0] || a - b);
  const mid: number[] = [];
  let acc = 0;
  for (const i of sorted) {
    const centerOfMass = (acc + w[i]! / 2) / c.weight;
    acc += w[i]!;
    if (centerOfMass >= 0.25 && centerOfMass <= 0.75) mid.push(i);
  }
  return meanLab(labs, mid.length ? mid : sorted, w);
}

interface Grid {
  cols: number;
  cell: number[];
  sampleAt: Map<number, number>;
}

function neighbours(i: number, g: Grid): (number | undefined)[] {
  const key = g.cell[i]!;
  const col = key % g.cols;
  const out: (number | undefined)[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const c = col + dx;
      out.push(c < 0 || c >= g.cols ? undefined : g.sampleAt.get(key + dy * g.cols + dx));
    }
  return out;
}

/**
 * Background removal also deletes garment parts that happen to match the sheet: the white stripes of a
 * navy-and-white shirt on a white bed. Those are thin bands enclosed by the garment, so a morphological
 * closing of the garment mask (grow by `r` samples, then shrink back) puts them back, while the outline
 * and anything wider than ~2r (the gap between sleeve and body) stays background.
 */
function closeGaps(garment: number[], g: Grid, rows: number, r = 2): number[] {
  const { cols } = g;
  const at = (x: number, y: number, m: Uint8Array) => (x >= 0 && x < cols && y >= 0 && y < rows ? m[y * cols + x]! : 0);
  const mask = new Uint8Array(rows * cols);
  for (const i of garment) mask[g.cell[i]!] = 1;
  const grown = new Uint8Array(rows * cols);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let hit = 0;
      for (let dy = -r; dy <= r && !hit; dy++) for (let dx = -r; dx <= r && !hit; dx++) hit = at(x + dx, y + dy, mask);
      grown[y * cols + x] = hit;
    }
  const closed: number[] = [];
  for (const [key, i] of g.sampleAt) {
    if (mask[key]) {
      closed.push(i);
      continue;
    }
    const x = key % cols;
    const y = (key - x) / cols;
    let all = 1;
    for (let dy = -r; dy <= r && all; dy++)
      for (let dx = -r; dx <= r && all; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || xx >= cols || yy < 0 || yy >= rows) continue; // the frame edge doesn't erode
        all = grown[yy * cols + xx]!;
      }
    if (all) closed.push(i);
  }
  return closed.sort((a, b) => a - b);
}

/**
 * Which pixels are the garment, for a one-time cutout. Same border test as extractPalette, on a finer grid.
 * Null when the border isn't one plain background (a busy room, or the garment fills the frame): keep the photo.
 */
export function foregroundMask(img: RawImage): Uint8Array | null {
  const { data, width, height, channels } = img;
  if (!(width > 0 && height > 0 && Number.isInteger(width) && Number.isInteger(height)))
    throw new Error(`Bad image size: ${width}x${height}`);
  if (channels !== 3 && channels !== 4) throw new Error(`Bad channel count: ${channels}`);
  if (data.length < width * height * channels) throw new Error('Image data is shorter than width × height × channels');

  const step = Math.max(2, Math.ceil(Math.sqrt((width * height) / 80_000)));
  const bw = Math.max(1, Math.round(width * BORDER));
  const bh = Math.max(1, Math.round(height * BORDER));
  const cols = Math.ceil((width - (step >> 1)) / step);
  const rows = Math.ceil((height - (step >> 1)) / step);
  const labs: Lab[] = [];
  const border: number[] = [];
  const cell: number[] = [];
  const sampleAt = new Map<number, number>();
  for (let y = step >> 1; y < height; y += step) {
    for (let x = step >> 1; x < width; x += step) {
      const p = (y * width + x) * channels;
      if (channels === 4 && data[p + 3]! < 128) continue;
      const key = ((y - (step >> 1)) / step) * cols + (x - (step >> 1)) / step;
      cell.push(key);
      sampleAt.set(key, labs.length);
      if (x < bw || x >= width - bw || y < bh || y >= height - bh) border.push(labs.length);
      labs.push(linearToOklab(LINEAR[data[p]!]!, LINEAR[data[p + 1]!]!, LINEAR[data[p + 2]!]!));
    }
  }
  const bgMembers = findBackground(labs, border);
  if (!bgMembers) return null;
  const bg = meanLab(labs, bgMembers);
  const rms = Math.sqrt(bgMembers.reduce((s, i) => s + bgDist(labs[i]!, bg) ** 2, 0) / bgMembers.length);
  const cutoff = clamp(3 * rms, 0.04, 0.1);
  const kept = labs.map((_, i) => i).filter((i) => bgDist(labs[i]!, bg) > cutoff);
  if (kept.length < MIN_COVERAGE * labs.length) return null;
  const garment = new Set(closeGaps(kept, { cols, cell, sampleAt }, rows));

  const alpha = new Uint8Array(width * height);
  for (const i of garment) {
    const key = cell[i]!;
    const col = key % cols;
    const row = (key - col) / cols;
    const x0 = col * step;
    const y0 = row * step;
    const x1 = Math.min(width, x0 + step);
    const y1 = Math.min(height, y0 + step);
    for (let y = y0; y < y1; y++) alpha.fill(255, y * width + x0, y * width + x1);
  }
  return alpha;
}

/** 1 for garment samples within two grid steps of the background (or the frame), else 0. */
function edgeRings(garment: number[], g: Grid, n: number): Uint8Array {
  const inGarment = new Uint8Array(n);
  for (const i of garment) inGarment[i] = 1;
  const ring1 = new Uint8Array(n);
  for (const i of garment) if (neighbours(i, g).some((j) => j === undefined || !inGarment[j])) ring1[i] = 1;
  const rings = Uint8Array.from(ring1);
  for (const i of garment) if (!ring1[i] && neighbours(i, g).some((j) => j !== undefined && ring1[j])) rings[i] = 1;
  return rings;
}

/**
 * A garment casts a soft shadow on the sheet. It survives background removal (it's darker than the
 * sheet) but it's just the sheet's own color, dimmer, hugging the garment's outline: same tint as the
 * background, lower lightness, a minor share, mostly within two samples of the background.
 * A grey garment on a white sheet has the same tint, but it's the main color and has an interior.
 */
function dropCastShadows(clusters: Cluster[], bg: Lab, edge: Uint8Array): Cluster[] {
  const total = clusters.reduce((s, c) => s + c.weight, 0);
  const [Lb, ab, bb] = bg;
  const kept = clusters.filter((c) => {
    const [L, a, b] = c.center;
    if (!(L < Lb - 0.02 && L > Lb - 0.45) || c.weight > 0.3 * total) return true;
    const tint = Math.hypot(a / Math.max(L, 0.15) - ab / Math.max(Lb, 0.15), b / Math.max(L, 0.15) - bb / Math.max(Lb, 0.15)) * ((L + Lb) / 2);
    if (tint > 0.03) return true;
    const nearEdge = c.members.reduce((n, i) => n + edge[i]!, 0) / c.members.length;
    return nearEdge < 0.6;
  });
  return kept.length ? kept : clusters;
}

const toSrgb01 = (lab: Lab): Rgb => oklabToLinear(lab).map((v) => fromLinear(clamp(v, 0, 1)) / 255) as Rgb;

/**
 * Where two colors meet (stripes, prints), lens blur and JPEG make a thin band of in-between pixels
 * that clusters into a fake third color. A minor cluster lying on the straight line between two bigger
 * ones (in encoded sRGB, where the blending happens), with almost no interior pixels of its own, is
 * such a blend: its share goes back to the two colors it came from. A real third color (light blue next
 * to navy and white) sits well off that line, and a real block of color has an interior.
 */
function foldBlends(clusters: Cluster[], g: Grid): Cluster[] {
  const cs = clusters.toSorted((a, b) => b.weight - a.weight).map((c) => ({ ...c }));
  const total = cs.reduce((s, c) => s + c.weight, 0);
  const label = new Map<number, number>();
  for (let k = cs.length - 1; k >= 2; k--) {
    const c = cs[k]!;
    if (c.weight > 0.2 * total) continue;
    const p = toSrgb01(c.center);
    let best: { i: number; j: number; t: number; dist: number } | null = null;
    for (let i = 0; i < k; i++)
      for (let j = i + 1; j < k; j++) {
        const A = toSrgb01(cs[i]!.center);
        const B = toSrgb01(cs[j]!.center);
        const d = B.map((v, n) => v - A[n]!);
        const dd = d.reduce((s, v) => s + v * v, 0);
        if (dd < 0.25 ** 2) continue; // the parents must be clearly different colors
        const t = p.reduce((s, v, n) => s + (v - A[n]!) * d[n]!, 0) / dd;
        if (t < 0.1 || t > 0.9) continue;
        const dist = Math.hypot(...p.map((v, n) => v - (A[n]! + t * d[n]!)));
        if (dist < 0.045 && (!best || dist < best.dist)) best = { i, j, t, dist };
      }
    if (!best) continue;
    label.clear();
    for (const m of c.members) label.set(m, 1);
    const interior = c.members.filter((m) => neighbours(m, g).every((n) => n !== undefined && label.has(n))).length / c.members.length;
    if (interior >= 0.3) continue;
    cs[best.i]!.weight += c.weight * (1 - best.t);
    cs[best.j]!.weight += c.weight * best.t;
    cs.splice(k, 1);
  }
  return cs;
}

/**
 * Measure a garment's colors from a photo of ONE garment (laid flat or hanging).
 * Grid-samples ≤15k pixels, detects a plain background from the border, white-balances against it
 * when it's a light neutral (or against `whiteRef`), removes it, clusters the rest in OKLab with a
 * center weight, merges shading variants, and names each color.
 */
export function extractPalette(
  img: RawImage,
  opts: { whiteRef?: Rgb | 'auto' | null; maxColors?: number } = {},
): PaletteResult {
  const { data, width, height, channels } = img;
  if (!(width > 0 && height > 0 && Number.isInteger(width) && Number.isInteger(height)))
    throw new Error(`Bad image size: ${width}x${height}`);
  if (channels !== 3 && channels !== 4) throw new Error(`Bad channel count: ${channels}`);
  if (data.length < width * height * channels) throw new Error('Image data is shorter than width × height × channels');
  const whiteRef = opts.whiteRef === undefined ? 'auto' : opts.whiteRef;
  const maxColors = opts.maxColors ?? 4;

  // 1. Deterministic grid sample.
  const step = Math.max(1, Math.ceil(Math.sqrt((width * height) / MAX_SAMPLES)));
  const bw = Math.max(1, Math.round(width * BORDER));
  const bh = Math.max(1, Math.round(height * BORDER));
  const rgb: Rgb[] = []; // linear
  const weight: number[] = [];
  const border: number[] = [];
  const cols = Math.ceil((width - (step >> 1)) / step);
  const cell: number[] = []; // sample index → grid cell (row * cols + col)
  const sampleAt = new Map<number, number>(); // grid cell → sample index
  for (let y = step >> 1; y < height; y += step) {
    for (let x = step >> 1; x < width; x += step) {
      const p = (y * width + x) * channels;
      if (channels === 4 && data[p + 3]! < 128) continue;
      const key = ((y - (step >> 1)) / step) * cols + (x - (step >> 1)) / step;
      cell.push(key);
      sampleAt.set(key, rgb.length);
      if (x < bw || x >= width - bw || y < bh || y >= height - bh) border.push(rgb.length);
      rgb.push([LINEAR[data[p]!]!, LINEAR[data[p + 1]!]!, LINEAR[data[p + 2]!]!]);
      const dx = (x + 0.5) / width - 0.5;
      const dy = (y + 0.5) / height - 0.5;
      weight.push(Math.exp(-(dx * dx + dy * dy) / (2 * CENTER_SIGMA ** 2)));
    }
  }
  if (rgb.length === 0) return { palette: [], background: null, calibration: 'none', coverage: 0 };
  let labs = rgb.map((c) => linearToOklab(...c));

  // 2. Background from the border band, segmented on the raw photo. The cutoff adapts to how uneven
  // the background is (folds, light falloff). If nothing is left, the "background" was the garment
  // filling the frame.
  let bgMembers = findBackground(labs, border);
  let garment = labs.map((_, i) => i);
  if (bgMembers) {
    const bg = meanLab(labs, bgMembers);
    const rms = Math.sqrt(bgMembers.reduce((s, i) => s + bgDist(labs[i]!, bg) ** 2, 0) / bgMembers.length);
    const cutoff = clamp(3 * rms, 0.04, 0.1);
    const kept = garment.filter((i) => bgDist(labs[i]!, bg) > cutoff);
    if (kept.length >= MIN_COVERAGE * labs.length) garment = closeGaps(kept, { cols, cell, sampleAt }, Math.ceil((height - (step >> 1)) / step));
    else bgMembers = null;
  }

  // 3. White balance, in linear RGB, before measuring.
  let gains: Rgb | null = null;
  let calibration: PaletteResult['calibration'] = 'none';
  if (Array.isArray(whiteRef)) {
    gains = whiteBalanceGains(whiteRef);
    calibration = 'manual';
  } else if (whiteRef === 'auto' && bgMembers) {
    const [L, C] = oklabToOklch(meanLab(labs, bgMembers));
    if (L >= AUTO_WB.minL && C <= AUTO_WB.maxC) {
      const mean: Rgb = [0, 0, 0];
      for (const i of bgMembers) for (let c = 0; c < 3; c++) mean[c]! += rgb[i]![c]! / bgMembers.length;
      gains = gainsFromLinear(mean);
      calibration = 'background';
    }
  }
  if (gains) {
    const g = gains;
    labs = rgb.map(([r, gr, b]) => linearToOklab(Math.min(1, r * g[0]), Math.min(1, gr * g[1]), Math.min(1, b * g[2])));
  }

  const background = bgMembers ? swatchFromLab(meanLab(labs, bgMembers), 1 - garment.length / labs.length) : null;
  const coverage = round(garment.length / labs.length, 3);

  // 4–5. Cluster the center-weighted garment pixels, merge shading variants, describe each by its mid-lightness pixels.
  let clusters = mergeShading(kmeans(labs, weight, garment, K), labs, weight);
  const grid = { cols, cell, sampleAt };
  if (bgMembers) clusters = dropCastShadows(clusters, meanLab(labs, bgMembers), edgeRings(garment, grid, labs.length));
  clusters = foldBlends(clusters, grid);
  const total = clusters.reduce((s, c) => s + c.weight, 0);
  const byName = new Map<string, { lab: Lab; share: number }>();
  for (const c of clusters) {
    const lab = midLightness(c, labs, weight);
    const share = c.weight / total;
    const { name } = nameColor(lab);
    const prev = byName.get(name);
    // Two clusters with the same name are one color to the owner: combine them.
    if (prev) {
      const s = prev.share + share;
      prev.lab = prev.lab.map((v, j) => (v * prev.share + lab[j]! * share) / s) as Lab;
      prev.share = s;
    } else byName.set(name, { lab, share });
  }

  // 6. Keep the real colors, main first.
  const kept = [...byName.values()]
    .filter((c) => c.share >= MIN_SHARE)
    .sort((a, b) => b.share - a.share || a.lab[0] - b.lab[0])
    .slice(0, Math.max(1, maxColors));
  const keptTotal = kept.reduce((s, c) => s + c.share, 0);
  return { palette: kept.map((c) => swatchFromLab(c.lab, c.share / keptTotal)), background, calibration, coverage };
}

// ---- outfit color harmony ----

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

// Neutral groups for the classic-pairing table.
const GROUP: Record<string, string> = {
  black: 'black',
  charcoal: 'grey',
  'dark grey': 'grey',
  grey: 'grey',
  'light grey': 'grey',
  silver: 'grey',
  white: 'white',
  'off-white': 'white',
  ivory: 'white',
  cream: 'white',
  beige: 'beige',
  sand: 'beige',
  stone: 'beige',
  khaki: 'beige',
  taupe: 'beige',
  camel: 'camel',
  tan: 'camel',
  cognac: 'camel',
  brown: 'brown',
  chocolate: 'brown',
  navy: 'navy',
  midnight: 'navy',
  denim: 'denim',
  indigo: 'denim',
  olive: 'olive',
  'army green': 'olive',
};
const CLASSIC = new Set(
  [
    'navy grey',
    'navy white',
    'navy beige',
    'navy camel',
    'navy brown',
    'grey white',
    'black grey',
    'black white',
    'black camel',
    'camel grey',
    'camel white',
    'denim white',
    'denim grey',
    'brown denim',
    'camel denim',
    'beige white',
    'brown white',
    'beige olive',
    'olive white',
    'denim olive',
  ].map((p) => p.split(' ').sort().join(' ')),
);
const groupOf = (s: Swatch) => (Object.hasOwn(GROUP, s.name) ? GROUP[s.name]! : null);
const isBlack = (s: Swatch) => groupOf(s) === 'black';
const isNavy = (s: Swatch) => groupOf(s) === 'navy';
const isBrown = (s: Swatch) => s.family === 'earth' && s.oklch[0] < 0.55;
const labOf = (s: Swatch) => oklchToOklab(s.oklch);

/**
 * Color harmony of a whole outfit, 0..1, with short human notes (most important first).
 * Pass one palette per piece, top and bottom (or the one-piece) first: the first two are checked for
 * blending into each other. Empty palettes are skipped.
 */
export function outfitColorScore(palettes: Swatch[][]): { score: number; notes: string[] } {
  const pieces = palettes.filter((p) => p.length > 0);
  if (pieces.length < 2) return { score: 0.75, notes: [] }; // nothing to judge against
  const mains = pieces.map((p) => p[0]!);
  const notes: string[] = [];
  let score: number;

  // Accent hues: each piece's dominant non-neutral colors, grouped when within 25° of each other.
  const accents: { name: string; hue: number; chroma: number; share: number }[] = [];
  for (const s of pieces.flatMap((p) => p.filter((s, i) => i === 0 || s.share >= 0.25)).filter((s) => !s.neutral)) {
    const g = accents.find((a) => hueGap(a.hue, s.oklch[2]) <= 25);
    if (g) {
      if (s.share > g.share) Object.assign(g, { name: s.name, share: s.share });
      g.chroma = Math.max(g.chroma, s.oklch[1]);
    } else accents.push({ name: s.name, hue: s.oklch[2], chroma: s.oklch[1], share: s.share });
  }

  if (accents.length === 0) {
    score = 0.8;
  } else if (accents.length === 1) {
    score = 0.88; // the textbook formula; a hair under a classic all-neutral pairing (0.9)
    notes.push(`one accent (${accents[0]!.name}) over neutrals`);
  } else if (accents.length === 2) {
    const [a, b] = accents as [(typeof accents)[0], (typeof accents)[0]];
    const gap = hueGap(a.hue, b.hue);
    const loud = a.chroma >= 0.1 && b.chroma >= 0.1;
    if (gap <= 40) {
      score = 0.78;
      notes.push(`${a.name} and ${b.name}: analogous, easy harmony`);
    } else if (gap >= 145) {
      score = 0.8;
      notes.push(`${a.name} and ${b.name}: complementary contrast`);
    } else if (gap <= 130 && loud) {
      // Near-but-not-matching saturated hues. OKLCh puts red↔green at ~121°, hence 130 rather than 120.
      score = 0.25;
      notes.push(`${a.name} and ${b.name} clash`);
    } else {
      score = loud ? 0.5 : 0.62;
      notes.push(`${a.name} and ${b.name}: an unusual mix`);
    }
  } else {
    score = 0.35;
    notes.push(`too many accents (${accents.map((a) => a.name).join(', ')})`);
  }

  // Acceptable-but-not-best neutral pairs between pieces' main colors, penalized once each.
  let pairFlagged = false; // top/bottom already judged: skip the blend check below
  for (let i = 0; i < mains.length; i++)
    for (let j = i + 1; j < mains.length; j++) {
      const [a, b] = [mains[i]!, mains[j]!];
      const note =
        (isBlack(a) && isNavy(b)) || (isNavy(a) && isBlack(b))
          ? 'black + navy: works, but low contrast'
          : (isBlack(a) && isBrown(b)) || (isBrown(a) && isBlack(b))
            ? 'brown + black: fine, not a classic pairing'
            : null;
      if (!note) continue;
      if (i === 0 && j === 1) pairFlagged = true;
      if (!notes.includes(note)) {
        score -= 0.1;
        notes.push(note);
      }
    }
  if (accents.length === 0) {
    const classic = mains
      .flatMap((a, i) => mains.slice(i + 1).map((b) => [a, b] as const))
      .find(([a, b]) => CLASSIC.has([groupOf(a), groupOf(b)].sort().join(' ')));
    if (classic) {
      score += 0.1;
      notes.unshift(`${classic[0].name} + ${classic[1].name}: a classic neutral base`);
    }
  }

  // Lightness: tonal outfits need light/dark contrast; top and bottom shouldn't almost-match.
  const Ls = mains.map((s) => s.oklch[0]);
  const range = Math.max(...Ls) - Math.min(...Ls);
  const chromatic = mains.every((s) => s.oklch[1] >= 0.03);
  const tonal = chromatic && mains.every((s) => hueGap(s.oklch[2], mains[0]!.oklch[2]) <= 30);
  const same = mains.every((s) => deltaE(labOf(s), labOf(mains[0]!)) <= 0.035);
  const [top, bottom] = mains as [Swatch, Swatch];
  const topBottomDE = deltaE(labOf(top), labOf(bottom));
  if (same) {
    notes.push(`head-to-toe ${top.name}`);
  } else if (tonal && range >= 0.15) {
    score += 0.06;
    notes.push(`tonal ${top.family} with light/dark contrast`);
  } else if (tonal && range < 0.08) {
    score -= 0.15;
    notes.push('tonal but flat: needs light/dark contrast');
  } else if (!pairFlagged && Math.abs(top.oklch[0] - bottom.oklch[0]) < 0.07 && topBottomDE > 0.035 && topBottomDE < 0.15) {
    // Close in lightness AND in color, but not the same: reads as a near-miss rather than a choice.
    score -= 0.12;
    notes.push(`${top.name} and ${bottom.name} blend together: too close in lightness`);
  }
  if (notes.length === 0) notes.push(`${[...new Set(mains.map((s) => s.name))].join(' + ')}: easy neutrals`);
  return { score: round(clamp(score, 0, 1), 3), notes };
}
