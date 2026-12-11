import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Swatch } from '../src/types.ts';
import {
  NAMED_COLORS,
  deltaE,
  extractPalette,
  foregroundMask,
  hexToRgb,
  nameColor,
  oklabToOklch,
  oklchToHex,
  oklchToOklab,
  outfitColorScore,
  rgbToHex,
  rgbToOklab,
  swatchFromHex,
  swatchFromName,
  swatchFromRgb,
  whiteBalanceGains,
} from '../src/core/color.ts';
import type { RawImage, Rgb } from '../src/core/color.ts';

// ---- synthetic photos ----

type Paint = (x: number, y: number) => Rgb | [number, number, number, number];

function image(width: number, height: number, paint: Paint): RawImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  return { data, width, height, channels: 4 };
}

// Deterministic sensor noise, ±6 levels.
const noise = (x: number, y: number) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0) % 13 - 6;
const noisy = ([r, g, b]: Rgb, x: number, y: number): Rgb => [r + noise(x, y), g + noise(y, x), b + noise(x + 7, y)];

// A light cast in linear RGB (e.g. warm indoor bulb): multiply each channel's linear value.
const lin = (c: number) => ((c / 255 + 0.055) / 1.055) ** 2.4;
const unlin = (l: number) => 255 * (1.055 * l ** (1 / 2.4) - 0.055);
const cast = ([r, g, b]: Rgb, k: Rgb): Rgb => [unlin(lin(r) * k[0]), unlin(lin(g) * k[1]), unlin(lin(b) * k[2])];
const WARM: Rgb = [1, 0.72, 0.45];

const inRect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
const NAVY = hexToRgb('#1f2a44');
const WHITE: Rgb = [246, 246, 244];

/** A garment rectangle (center 60% × 60%) on a plain background. */
const garmentOn = (bg: Rgb, garment: (x: number, y: number) => Rgb, k: Rgb = [1, 1, 1]) =>
  image(200, 150, (x, y) => noisy(cast(inRect(x, y, 40, 30, 160, 120) ? garment(x, y) : bg, k), x, y));

const names = (p: Swatch[]) => p.map((s) => s.name);

// ---- conversions ----

test('OKLab conversions match reference values', () => {
  const [L, a, b] = rgbToOklab(255, 255, 255);
  assert.ok(Math.abs(L - 1) < 1e-4 && Math.abs(a) < 1e-4 && Math.abs(b) < 1e-4);
  assert.ok(Math.abs(rgbToOklab(0, 0, 0)[0]) < 1e-9);
  const [rl, rc, rh] = oklabToOklch(rgbToOklab(255, 0, 0));
  assert.ok(Math.abs(rl - 0.628) < 0.001, `L ${rl}`);
  assert.ok(Math.abs(rc - 0.258) < 0.001, `C ${rc}`);
  assert.ok(Math.abs(rh - 29.2) < 0.1, `h ${rh}`);
  assert.equal(deltaE(rgbToOklab(0, 0, 0), rgbToOklab(255, 255, 255)).toFixed(4), '1.0000');
  assert.equal(deltaE([0.5, 0.1, -0.1], [0.5, 0.1, -0.1]), 0);
});

test('hex and OKLCh round-trip', () => {
  assert.deepEqual(hexToRgb('#1F3A5F'), [31, 58, 95]);
  assert.deepEqual(hexToRgb('fff'), [255, 255, 255]);
  assert.throws(() => hexToRgb('#12345'), /Bad hex/);
  for (const hex of ['#000000', '#ffffff', '#1f3a5f', '#c19a6b', '#ff0000', '#00ff00', '#0000ff', '#6d1a2a', '#808080']) {
    assert.equal(rgbToHex(...hexToRgb(hex)), hex);
    assert.equal(oklchToHex(oklabToOklch(rgbToOklab(...hexToRgb(hex)))), hex);
  }
  const lab = rgbToOklab(31, 58, 95);
  const back = oklchToOklab(oklabToOklch(lab));
  assert.ok(deltaE(lab, back) < 1e-9);
});

test('oklchToHex clips out-of-gamut colors by reducing chroma, keeping lightness and hue', () => {
  const hex = oklchToHex([0.7, 0.4, 150]);
  const [L, C, h] = oklabToOklch(rgbToOklab(...hexToRgb(hex)));
  assert.ok(Math.abs(L - 0.7) < 0.01, `L ${L}`);
  assert.ok(C < 0.4 && C > 0.1, `C ${C}`);
  assert.ok(Math.abs(h - 150) < 3, `h ${h}`);
  assert.equal(oklchToHex([1.2, 0, 0]), '#ffffff');
  assert.equal(oklchToHex([-0.1, 0, 0]), '#000000');
});

// ---- naming ----

test('names garment colors the way people say them', () => {
  const cases: [string, string][] = [
    ['#1f2a44', 'navy'],
    ['#1c2438', 'navy'], // dark navy stays navy, not black
    ['#5d7ca3', 'denim'],
    ['#7b97ba', 'denim'], // faded denim
    ['#c19a6b', 'camel'],
    ['#6b6b3a', 'olive'],
    ['#6d1a2a', 'burgundy'],
    ['#3a3a3a', 'charcoal'],
    ['#1e1e1e', 'black'],
    ['#262626', 'black'],
    ['#f2efe6', 'off-white'],
    ['#fdfdfd', 'white'],
    ['#808080', 'grey'],
    ['#ff0000', 'red'],
    ['#4b5320', 'army green'],
  ];
  for (const [hex, want] of cases) assert.equal(nameColor(hex).name, want, hex);
  assert.equal(nameColor(rgbToOklab(31, 42, 68)).name, 'navy'); // OKLab input
});

test('named palette: every entry names itself; neutrals follow fashion convention', () => {
  assert.ok(NAMED_COLORS.length >= 55 && NAMED_COLORS.length <= 70, `${NAMED_COLORS.length}`);
  assert.equal(new Set(NAMED_COLORS.map((c) => c.name)).size, NAMED_COLORS.length);
  for (const c of NAMED_COLORS) assert.equal(nameColor(c.hex).name, c.name, c.name);
  const by = (n: string) => NAMED_COLORS.find((c) => c.name === n)!;
  for (const n of ['black', 'white', 'grey', 'navy', 'denim', 'olive', 'army green', 'camel', 'brown', 'khaki', 'cream', 'midnight'])
    assert.equal(by(n).neutral, true, n);
  for (const n of ['red', 'rust', 'burgundy', 'mustard', 'sage', 'pink', 'teal', 'lavender']) assert.equal(by(n).neutral, false, n);
  const families = new Set(['neutral', 'earth', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink']);
  for (const c of NAMED_COLORS) assert.ok(families.has(c.family), c.family);
  // The plain color words the agent is told to use all exist.
  for (const w of ['black', 'white', 'grey', 'navy', 'blue', 'light blue', 'beige', 'brown', 'tan', 'olive', 'green', 'burgundy', 'red', 'pink', 'yellow', 'orange', 'purple', 'cream', 'silver', 'indigo'])
    assert.ok(swatchFromName(w), w);
});

test('swatchFromName: case, synonyms and modifiers', () => {
  const s = swatchFromName('Navy', 0.6)!;
  assert.equal(s.name, 'navy');
  assert.equal(s.share, 0.6);
  assert.equal(s.neutral, true);
  assert.equal(s.family, 'blue');
  assert.match(s.hex, /^#[0-9a-f]{6}$/);
  assert.equal(swatchFromName('Gray')!.name, 'grey');
  assert.equal(swatchFromName('light gray')!.name, 'light grey');
  assert.equal(swatchFromName('jeans')!.name, 'denim');
  assert.equal(swatchFromName('jean')!.name, 'denim');
  assert.equal(swatchFromName('navy blue')!.name, 'navy');
  assert.equal(swatchFromName('olive green')!.name, 'olive');
  assert.equal(swatchFromName('heather gray')!.name, 'grey');
  assert.equal(swatchFromName('  Off White ')!.name, 'off-white');
  assert.equal(swatchFromName('plaid'), null);
  assert.equal(swatchFromName(''), null);
  assert.equal(swatchFromName('constructor'), null);
});

test('swatchFromRgb / swatchFromHex describe a picked color', () => {
  const s = swatchFromRgb(31, 42, 68, 0.5);
  assert.equal(s.name, 'navy');
  assert.equal(s.hex, '#1f2a44');
  assert.equal(s.share, 0.5);
  assert.deepEqual(swatchFromHex('#1f2a44', 0.5), s);
  assert.ok(s.oklch[0] > 0.25 && s.oklch[0] < 0.35);
});

// ---- white balance ----

test('whiteBalanceGains maps the reference to a neutral grey and clamps', () => {
  assert.deepEqual(whiteBalanceGains([128, 128, 128]).map((g) => g.toFixed(6)), ['1.000000', '1.000000', '1.000000']);
  const ref = cast(WHITE, WARM);
  const g = whiteBalanceGains(ref);
  const balanced = ref.map((c, i) => lin(c) * g[i]!);
  assert.ok(Math.max(...balanced) - Math.min(...balanced) < 1e-3, `${balanced}`);
  assert.ok(g[2] > g[1] && g[1] > g[0], 'a warm cast needs more blue than red');
  for (const v of whiteBalanceGains([255, 5, 5])) assert.ok(v >= 0.5 && v <= 2);
  assert.deepEqual(whiteBalanceGains([0, 0, 0]), [1, 1, 1]);
});

// ---- extraction ----

test('navy garment on a white sheet: background found, calibrated, named navy', () => {
  const r = extractPalette(garmentOn(WHITE, () => NAVY));
  assert.equal(r.calibration, 'background');
  assert.ok(r.background, 'background detected');
  assert.ok(['white', 'off-white'].includes(r.background.name), r.background.name);
  assert.equal(r.palette.length, 1);
  assert.equal(r.palette[0]!.name, 'navy');
  assert.equal(r.palette[0]!.share, 1);
  assert.ok(deltaE(oklchToOklab(r.palette[0]!.oklch), rgbToOklab(...NAVY)) < 0.02);
  assert.ok(Math.abs(r.coverage - 0.36) < 0.03, `coverage ${r.coverage}`); // the rectangle is 60% × 60%
});

test('warm color cast: auto white balance against the sheet, or a manual reference', () => {
  const photo = garmentOn(WHITE, () => hexToRgb('#5d7ca3'), WARM); // faded denim under a warm bulb
  const raw = extractPalette(photo, { whiteRef: null });
  assert.equal(raw.calibration, 'none');
  assert.notEqual(raw.palette[0]!.name, 'denim', 'the cast alone should mislead the naming');

  const auto = extractPalette(photo);
  assert.equal(auto.calibration, 'background');
  assert.equal(auto.palette[0]!.name, 'denim');

  const manual = extractPalette(photo, { whiteRef: cast(WHITE, WARM) });
  assert.equal(manual.calibration, 'manual');
  assert.equal(manual.palette[0]!.name, 'denim');

  const navy = extractPalette(garmentOn(WHITE, () => NAVY, WARM));
  assert.equal(navy.palette[0]!.name, 'navy');
});

test('a dark or colored background is not used as a white reference', () => {
  const r = extractPalette(garmentOn([120, 80, 50], () => hexToRgb('#c19a6b'))); // camel on a wooden floor
  assert.equal(r.calibration, 'none');
  assert.ok(r.background);
  assert.equal(r.palette[0]!.name, 'camel');
});

test('striped garment: two colors, about 50/50', () => {
  const red = hexToRgb('#c42b2f');
  const r = extractPalette(garmentOn([205, 205, 205], (_, y) => (Math.floor(y / 6) % 2 ? red : NAVY)));
  assert.deepEqual(names(r.palette).toSorted(), ['navy', 'red']);
  for (const s of r.palette) assert.ok(Math.abs(s.share - 0.5) < 0.08, `${s.name} ${s.share}`);
  assert.ok(Math.abs(r.palette[0]!.share + r.palette[1]!.share - 1) < 0.002);
});

test('a soft shadow cast on the sheet is not a color', () => {
  const sheet: Rgb = [240, 237, 230];
  const img = image(200, 150, (x, y) => {
    if (inRect(x, y, 40, 30, 160, 120)) return noisy(NAVY, x, y);
    // An 8px shadow below-right of the garment, fading out.
    const dx = Math.max(0, x - 160, 44 - x);
    const dy = Math.max(0, y - 120, 34 - y);
    const d = Math.max(dx, dy);
    const inShadow = x >= 44 && x < 168 && y >= 34 && y < 128 && d < 8;
    return noisy(inShadow ? cast(sheet, [0.8 + d * 0.025, 0.8 + d * 0.025, 0.8 + d * 0.025]) : sheet, x, y);
  });
  assert.deepEqual(names(extractPalette(img).palette), ['navy']);
});

test('white stripes on a white sheet are kept, not cut away with the background', () => {
  const sheet: Rgb = [238, 237, 233];
  const r = extractPalette(garmentOn(sheet, (_, y) => (Math.floor(y / 6) % 2 ? [246, 246, 243] : NAVY)));
  assert.equal(r.palette.length, 2, JSON.stringify(r.palette));
  assert.ok(names(r.palette).includes('navy'));
  for (const s of r.palette) assert.ok(Math.abs(s.share - 0.5) < 0.1, `${s.name} ${s.share}`);
});

test('blurred stripe edges fold back into the two real colors', () => {
  const blue = hexToRgb('#4867a2');
  const white: Rgb = [244, 243, 239];
  const mix = (t: number): Rgb => [0, 1, 2].map((n) => blue[n]! * (1 - t) + white[n]! * t) as Rgb;
  // 8px stripes with a 2-row soft edge on each side (33% / 67% mixes), like a real photo.
  const row = (y: number): Rgb => [blue, blue, blue, blue, mix(0.33), mix(0.67), white, white, white, white, mix(0.67), mix(0.33)][y % 12]!;
  const r = extractPalette(garmentOn([200, 200, 200], (_, y) => row(y)));
  assert.equal(r.palette.length, 2, JSON.stringify(r.palette.map((s) => `${s.name} ${s.share}`)));
});

test('a real third stripe color stays (light blue between navy and white)', () => {
  const lightBlue = hexToRgb('#9bb7d4');
  const r = extractPalette(garmentOn([200, 200, 200], (_, y) => [NAVY, WHITE, lightBlue][Math.floor(y / 8) % 3]!));
  assert.equal(r.palette.length, 3, JSON.stringify(r.palette.map((s) => s.name)));
});

test('folds and shading of one fabric collapse into ONE swatch', () => {
  const base = hexToRgb('#a3472a'); // rust
  const shade = (k: number): Rgb => base.map((c) => Math.min(255, c * k)) as Rgb;
  const r = extractPalette(garmentOn(WHITE, (x) => shade([1, 0.7, 1, 1.15, 0.85, 0.55, 1][Math.floor(x / 17) % 7]!)));
  assert.deepEqual(names(r.palette), ['rust']);

  const grey = extractPalette(garmentOn(WHITE, (x, y) => (Math.floor((x + y) / 20) % 2 ? [128, 128, 128] : [100, 100, 100])));
  assert.equal(grey.palette.length, 1, JSON.stringify(names(grey.palette)));
});

test('black and white stripes stay two colors (lightness alone can be a real difference)', () => {
  const r = extractPalette(garmentOn([150, 110, 80], (_, y) => (Math.floor(y / 8) % 2 ? [20, 20, 20] : [245, 245, 245])));
  assert.deepEqual(names(r.palette).toSorted(), ['black', 'white']);
});

test('small details under ~6% are dropped; maxColors caps the palette', () => {
  const photo = garmentOn(WHITE, (x, y) => (inRect(x, y, 95, 70, 105, 80) ? [240, 200, 40] : NAVY)); // tiny yellow logo
  assert.deepEqual(names(extractPalette(photo).palette), ['navy']);
  const bands: Rgb[] = [NAVY, [196, 43, 47], [240, 207, 58], [60, 138, 70]];
  const four = garmentOn(WHITE, (x) => bands[Math.floor((x - 40) / 30)]!);
  assert.equal(extractPalette(four).palette.length, 4);
  const two = extractPalette(four, { maxColors: 2 }).palette;
  assert.equal(two.length, 2);
  assert.ok(Math.abs(two[0]!.share + two[1]!.share - 1) < 0.002);
});

test('transparent pixels are ignored', () => {
  const cutout = image(100, 100, (x, y) => (inRect(x, y, 30, 30, 70, 70) ? [...NAVY, 255] : [0, 255, 0, 0]));
  const r = extractPalette(cutout);
  assert.deepEqual(names(r.palette), ['navy']);
  assert.equal(r.coverage, 1);
  assert.equal(r.background, null);
  const empty = extractPalette(image(10, 10, () => [255, 0, 0, 0]));
  assert.deepEqual(empty, { palette: [], background: null, calibration: 'none', coverage: 0 });
});

test('3-channel input and a full-frame garment (no background)', () => {
  const w = 64;
  const h = 48;
  const data = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) data.set(hexToRgb('#6b6b3a'), i * 3);
  const r = extractPalette({ data, width: w, height: h, channels: 3 });
  assert.deepEqual(names(r.palette), ['olive']);
  assert.equal(r.coverage, 1);
  assert.equal(r.background, null);
  assert.equal(r.calibration, 'none');
  // Same for a white shirt filling the frame: it is not "all background".
  const white = extractPalette(image(50, 50, (x, y) => noisy(WHITE, x, y)));
  assert.equal(white.palette[0]!.name, 'white');
});

test('deterministic: same photo, same answer', () => {
  const photo = garmentOn([200, 190, 180], (x, y) => (Math.floor((x * 3 + y) / 25) % 3 === 0 ? [180, 60, 40] : x % 40 < 20 ? NAVY : [90, 110, 150]), WARM);
  assert.deepEqual(extractPalette(photo), extractPalette(photo));
});

test('rejects malformed images', () => {
  assert.throws(() => extractPalette({ data: new Uint8Array(10), width: 4, height: 4, channels: 4 }), /shorter/);
  assert.throws(() => extractPalette({ data: new Uint8Array(0), width: 0, height: 4, channels: 4 }), /size/);
});

// ---- harmony ----

const sw = (name: string, share = 1) => swatchFromName(name, share)!;
const score = (...pieces: string[][]) => outfitColorScore(pieces.map((p) => p.map((n, i) => sw(n, i === 0 ? 0.6 : 0.4))));

test('classic neutrals beat clashing accents', () => {
  const navyGrey = score(['navy'], ['grey'], ['brown']);
  const redGreen = score(['red'], ['green'], ['white']);
  assert.ok(navyGrey.score > redGreen.score + 0.3, `${navyGrey.score} vs ${redGreen.score}`);
  assert.equal(navyGrey.notes[0], 'navy + grey: a classic neutral base');
  assert.ok(redGreen.notes.some((n) => n === 'red and green clash'), redGreen.notes.join('; '));
});

test('one accent over neutrals scores well and says so', () => {
  const r = score(['rust'], ['navy'], ['brown']);
  assert.equal(r.notes[0], 'one accent (rust) over neutrals');
  assert.ok(r.score >= 0.85, `${r.score}`);
});

test('analogous and complementary accents work; three accents is too many', () => {
  const analogous = score(['teal'], ['emerald'], ['white']); // ~35° apart
  const complementary = score(['red'], ['teal'], ['white']);
  const many = score(['red'], ['yellow'], ['blue']);
  assert.ok(complementary.score >= 0.75, `${complementary.notes}`);
  assert.match(complementary.notes[0]!, /complementary/);
  assert.match(many.notes[0]!, /too many accents/);
  assert.ok(many.score < complementary.score);
  assert.match(analogous.notes[0]!, /analogous/);
  assert.ok(analogous.score > score(['red'], ['green'], ['white']).score);
});

test('black + navy and brown + black are acceptable but not top-scoring', () => {
  const navyGrey = score(['navy'], ['grey'], ['white']);
  const blackNavy = score(['navy'], ['black'], ['white']);
  const brownBlack = score(['white'], ['black'], ['brown']);
  assert.ok(blackNavy.score < navyGrey.score && blackNavy.score >= 0.6, `${blackNavy.score}`);
  assert.ok(blackNavy.notes.includes('black + navy: works, but low contrast'));
  assert.ok(brownBlack.score < navyGrey.score && brownBlack.score >= 0.6, `${brownBlack.score}`);
});

test('lightness: tonal outfits need contrast; near-matching top and bottom blend', () => {
  const tonal = outfitColorScore([[sw('light blue')], [sw('cobalt')]]);
  assert.match(tonal.notes.join(';'), /tonal blue with light\/dark contrast/);
  const flat = outfitColorScore([[swatchFromHex('#3f6fb0')], [swatchFromHex('#4a6aa8')]]);
  assert.ok(flat.score < tonal.score, `${flat.score} vs ${tonal.score}`);
  const blend = score(['grey'], ['taupe']); // close in lightness and color, but not the same
  const contrast = score(['white'], ['taupe']);
  assert.ok(blend.score < contrast.score, `${blend.score} vs ${contrast.score}`);
  assert.match(blend.notes.join(';'), /blend together/);
  const allBlack = score(['black'], ['black'], ['black']);
  assert.equal(allBlack.notes[0], 'head-to-toe black');
});

test('empty palettes are skipped, not penalized', () => {
  assert.deepEqual(outfitColorScore([]), { score: 0.75, notes: [] });
  assert.deepEqual(outfitColorScore([[], [sw('navy')]]), { score: 0.75, notes: [] });
  assert.deepEqual(outfitColorScore([[sw('navy')], [], [sw('grey')]]), outfitColorScore([[sw('navy')], [sw('grey')]]));
});

test('foregroundMask keeps the garment and drops a plain background', () => {
  const sheet = image(80, 60, (x, y) => (x >= 18 && x < 62 && y >= 14 && y < 46 ? [20, 35, 80] : [244, 242, 236]));
  const alpha = foregroundMask(sheet);
  assert.ok(alpha);
  assert.equal(alpha[2 * 80 + 2], 0, 'the sheet is transparent');
  assert.equal(alpha[30 * 80 + 40], 255, 'the garment is opaque');
  const filled = image(40, 40, () => [20, 35, 80]);
  assert.equal(foregroundMask(filled), null, 'a frame with no plain background stays a photo');
});
