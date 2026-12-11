// node --test web/components/scan/sample.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { deltaE, oklchToOklab, rgbToOklab, swatchFromRgb } from '../../../src/core/color.ts';
import type { Rgb } from '../../../src/core/color.ts';
import { addSwatch, measure, renormalize, sampleRgb, whiteRefProblem } from './sample.ts';

// A navy piece in the middle of an off-white sheet, shot under warm light, with a little sensor noise.
function photo(cast: Rgb): { data: Uint8ClampedArray; width: number; height: number; channels: 4 } {
  const width = 200;
  const height = 250;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 3;
  const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 6;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const inside = x > 50 && x < 150 && y > 50 && y < 200;
      const base: Rgb = inside ? [34, 45, 72] : [236, 232, 223];
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = base[c]! * cast[c]! + noise();
      data[i + 3] = 255;
    }
  return { data, width, height, channels: 4 };
}
const lab = (rgb: Rgb) => rgbToOklab(...rgb);

test('picked colors match the measured palette under the automatic white balance', () => {
  const img = photo([1, 0.82, 0.6]);
  const m = measure(img, null);
  assert.equal(m.calibration, 'background');
  const picked = swatchFromRgb(...sampleRgb(img, 100, 125, 4, m.gains));
  assert.ok(deltaE(oklchToOklab(picked.oklch), oklchToOklab(m.palette[0]!.oklch)) < 0.02, `${picked.hex} vs ${m.palette[0]!.hex}`);
});

test('calibrating on the sheet removes a warm cast', () => {
  const img = photo([1, 0.82, 0.6]);
  const ref = sampleRgb(img, 20, 20, 8);
  assert.equal(whiteRefProblem(ref), null);
  const m = measure(img, ref);
  assert.equal(m.calibration, 'manual');
  assert.equal(m.palette[0]!.name, 'navy');
  // The navy it really is, within a just-noticeable difference or two (the sheet itself is slightly warm).
  const d = deltaE(oklchToOklab(m.palette[0]!.oklch), lab([34, 45, 72]));
  assert.ok(d < 0.04, `off by ${d.toFixed(3)}`);
});

test('dark or colored spots are refused as a white reference', () => {
  assert.match(whiteRefProblem([30, 30, 32])!, /too dark/);
  assert.match(whiteRefProblem([200, 40, 40])!, /a color/);
});

test('shares always sum to 1', () => {
  const a = swatchFromRgb(34, 45, 72, 0.7);
  const b = swatchFromRgb(240, 240, 240, 0.3);
  const added = addSwatch([a, b], swatchFromRgb(200, 40, 40));
  assert.deepEqual(
    added.map((s) => s.share),
    [0.467, 0.2, 0.333],
  );
  assert.deepEqual(renormalize([a]).map((s) => s.share), [1]);
});
