import type { ColorGroup } from '@/lib/colors';

// Geometry for the closet's color wheel, computed on the server so the SVG hydrates without float drift.
// Hue is the angle (OKLCh degrees, counterclockwise from the right); chroma is the distance from the middle.
// Greys, black and white have no real hue, so they sit together in the middle, darkest first.

export const SIZE = 320;
const C0 = SIZE / 2;
export const OUTER = 118;
const MAX_CHROMA = 0.2;
const GREY = 0.025; // below this chroma a color reads as grey/black/white

export type Dot = { name: string; hex: string; x: number; y: number; r: number; count: number; pieces: { id: number; name: string }[] };

const round = (n: number) => Math.round(n * 10) / 10;
const dotRadius = (count: number) => Math.min(22, 6.5 + 4 * Math.sqrt(count - 1));
const polar = (radius: number, deg: number) => ({ x: round(C0 + radius * Math.cos((deg * Math.PI) / 180)), y: round(C0 - radius * Math.sin((deg * Math.PI) / 180)) });

/** Where each family word sits on the rim (OKLCh hue of its typical color). */
export const RIM = [
  ['red', 25],
  ['orange', 55],
  ['yellow', 95],
  ['green', 145],
  ['teal', 195],
  ['blue', 260],
  ['purple', 305],
  ['pink', 350],
].map(([label, deg]) => ({ label: label as string, ...polar(OUTER + 13, deg as number), anchor: anchor(deg as number) }));

function anchor(deg: number): 'start' | 'middle' | 'end' {
  const c = Math.cos((deg * Math.PI) / 180);
  return c > 0.3 ? 'start' : c < -0.3 ? 'end' : 'middle';
}

export function layoutWheel(groups: (ColorGroup & { pieces: { id: number; name: string }[] })[]): { dots: Dot[]; core: number } {
  const greys = groups.filter((g) => g.oklch[1] < GREY).sort((a, b) => a.oklch[0] - b.oklch[0]);
  const colors = groups.filter((g) => g.oklch[1] >= GREY);
  const dot = (g: (typeof groups)[number], at: { x: number; y: number }): Dot => ({
    name: g.name,
    hex: g.hex,
    ...at,
    r: round(dotRadius(g.ids.length)),
    count: g.ids.length,
    pieces: g.pieces,
  });

  // The middle: one grey sits dead center; several share a small ring sized so they don't overlap.
  const ring = greys.length < 2 ? 0 : Math.max(14, greys.reduce((s, g) => s + 2 * dotRadius(g.ids.length) + 4, 0) / (2 * Math.PI));
  const core = Math.max(26, ring + Math.max(0, ...greys.map((g) => dotRadius(g.ids.length))) + 8);
  const dots = greys.map((g, n) => dot(g, polar(ring, 90 - (360 * n) / greys.length)));

  for (const g of colors) {
    const t = Math.sqrt(Math.min(1, (g.oklch[1] - GREY) / (MAX_CHROMA - GREY))); // sqrt spreads the many muted garment colors
    dots.push(dot(g, polar(core + (OUTER - core) * (0.2 + 0.8 * t), g.oklch[2])));
  }
  // Big dots first so the small ones stay on top and reachable.
  return { dots: dots.sort((a, b) => b.r - a.r), core: round(core) };
}
