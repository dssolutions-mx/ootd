// Color tools for the scan screen that don't touch the DOM. Relative import (not @ootd/) so `node --test` can load this file.
import { extractPalette, hexToRgb, oklabToOklch, rgbToOklab, whiteBalanceGains } from '../../../src/core/color.ts';
import type { PaletteResult, RawImage, Rgb } from '../../../src/core/color.ts';
import type { Swatch } from '../../../src/types.ts';

/** RGBA pixels, e.g. a canvas ImageData. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface Measurement extends PaletteResult {
  /** The linear-RGB white balance the palette was measured with; picked colors get the same. */
  gains: Rgb | null;
}

/** extractPalette plus the gains it used, so the eyedropper can apply the same white balance. */
export function measure(img: RawImage, whiteRef: Rgb | null): Measurement {
  const result = extractPalette(img, { whiteRef: whiteRef ?? 'auto' });
  if (whiteRef) return { ...result, gains: whiteBalanceGains(whiteRef) };
  if (result.calibration !== 'background') return { ...result, gains: null };
  // The core doesn't return its automatic gains. The same background measured without balancing gives them
  // (averaged in OKLab rather than linear light, which is far below a visible difference; see sample.test.ts).
  const raw = extractPalette(img, { whiteRef: null }).background;
  return { ...result, gains: raw ? whiteBalanceGains(hexToRgb(raw.hex)) : null };
}

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (l: number) => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);

/** Mean sRGB (0..255) of the (2r+1)² square around (x, y), averaged in linear light, then white-balanced like the core does. */
export function sampleRgb(img: Pixels, x: number, y: number, r: number, gains: Rgb | null = null): Rgb {
  const cx = Math.round(x);
  const cy = Math.round(y);
  const sum = [0, 0, 0];
  let n = 0;
  for (let py = Math.max(0, cy - r); py <= Math.min(img.height - 1, cy + r); py++) {
    for (let px = Math.max(0, cx - r); px <= Math.min(img.width - 1, cx + r); px++) {
      const i = (py * img.width + px) * 4;
      for (let c = 0; c < 3; c++) sum[c]! += toLinear(img.data[i + c]!);
      n++;
    }
  }
  return sum.map((s, c) => fromLinear(Math.min(1, (s / Math.max(1, n)) * (gains?.[c] ?? 1)))) as Rgb;
}

/** Why a spot can't serve as the white reference, or null when it can (white, light grey or a cast of either). */
export function whiteRefProblem(rgb: Rgb): string | null {
  const [L, C] = oklabToOklch(rgbToOklab(...rgb));
  if (L < 0.35) return 'That spot is too dark to calibrate from. Tap the white sheet or a sheet of paper.';
  if (C > 0.16) return 'That spot is a color, not white or grey. Tap the white sheet or a sheet of paper.';
  return null;
}

/** Shares rescaled to sum to 1 (3 decimals, like the core). */
export function renormalize(palette: Swatch[]): Swatch[] {
  const total = palette.reduce((s, x) => s + x.share, 0);
  return palette.map((s) => ({ ...s, share: Number((total > 0 ? s.share / total : 1 / palette.length).toFixed(3)) }));
}

// shortcut: a picked color's real share is unknown, so it gets an equal 1/(n+1) slice; measure coverage per color if shares start to matter.
export const addSwatch = (palette: Swatch[], s: Swatch): Swatch[] =>
  renormalize([...palette, { ...s, share: palette.length ? 1 / palette.length : 1 }]);

/** The item's `colors`: palette names, main first, no repeats, at most three (same rule as `ootd add`). */
export const colorNames = (palette: Swatch[]) => [...new Set(palette.map((s) => s.name))].slice(0, 3);
