// Ranks complete outfits from today's plan with no AI: color harmony + rotation + formality + pattern.
// Pure and deterministic: same plan, same suggestions.
import { deltaE, oklchToOklab, outfitColorScore, swatchFromName } from './color.ts';
import type { Candidate, Category, Suggestion, Swatch, TodayPlan } from '../types.ts';

const WEIGHTS = { color: 0.4, rotation: 0.35, formality: 0.15, pattern: 0.1 };
const LIKED_BONUS = 0.05;
const BASE_BEAM = 30; // best top+bottom / one-piece bases kept before adding shoes (12×12 tops×bottoms → 30)
const SHOES_PER_BASE = 3;
const BOLD = new Set(['stripe', 'check', 'print']); // 'texture' reads as solid
const BELTED_BOTTOMS = /jeans|chinos|trousers|shorts/;
const BELT_MATCH_DE = 0.12; // brown belt vs brown shoes: same leather tone within this OKLab distance
const ORDER: Record<Category, number> = { top: 0, one_piece: 0, bottom: 1, outerwear: 2, shoes: 3, accessory: 4 };
const CORE: Category[] = ['top', 'bottom', 'one_piece', 'outerwear', 'shoes'];
const PLACES: Record<string, string> = {
  office: 'the office',
  casual: 'a casual day',
  relaxed: 'a relaxed day',
  gym: 'the gym',
  dinner: 'dinner',
  formal: 'a formal event',
  date: 'a date',
  travel: 'travel',
  outdoor: 'the outdoors',
};

interface Piece {
  c: Candidate;
  slot: Category;
  palette: Swatch[];
  rotation: number; // 0..1 within the plan
}

interface Scored {
  pieces: Piece[];
  total: number;
  scores: Suggestion['scores'];
  notes: string[];
}

/** Measured palette, or one built from the color names (main color first, stripes/checks split evenly). */
function paletteOf(c: Candidate): Swatch[] {
  if (c.palette.length > 0) return c.palette;
  const found = c.colors.slice(0, 3).flatMap((n) => swatchFromName(n) ?? []);
  const even = c.pattern === 'stripe' || c.pattern === 'check' || found.length === 1;
  const w = found.map((_, i) => (even ? 1 : i === 0 ? 0.6 : 0.4 / (found.length - 1)));
  const sum = w.reduce((a, b) => a + b, 0);
  return found.map((s, i) => ({ ...s, share: w[i]! / sum }));
}

function formalityScore(fs: number[], range: TodayPlan['formality']): number {
  const spread = Math.max(...fs) - Math.min(...fs); // every piece within ±1 of the others
  const outside = fs.reduce((s, f) => s + Math.max(0, range.min - f, f - range.max), 0);
  return Math.max(0, 1 - (spread <= 1 ? 0 : spread === 2 ? 0.35 : 0.7) - 0.2 * outside);
}

function evaluate(pieces: Piece[], plan: TodayPlan): Scored {
  const color = outfitColorScore(pieces.map((p) => p.palette));
  const rotation = pieces.reduce((s, p) => s + p.rotation, 0) / pieces.length;
  const formality = formalityScore(
    pieces.map((p) => p.c.formality),
    plan.formality,
  );
  const bold = pieces.filter((p) => BOLD.has(p.c.pattern)).length;
  const pattern = bold <= 1 ? 1 : 0; // two bold patterns fight; this outweighs a modest rotation gain
  const total =
    WEIGHTS.color * color.score + WEIGHTS.rotation * rotation + WEIGHTS.formality * formality + WEIGHTS.pattern * pattern;
  return { pieces, total, scores: { rotation, color: color.score, formality, pattern }, notes: color.notes };
}

const idsOf = (s: Scored) => s.pieces.map((p) => p.c.id);
const keyOf = (ids: number[]) => ids.toSorted((a, b) => a - b).join(',');
const best = (xs: Scored[], n: number) =>
  xs.toSorted((a, b) => b.total - a.total || keyOf(idsOf(a)).localeCompare(keyOf(idsOf(b)))).slice(0, n);
const differ = (a: number[], b: number[]) =>
  Math.max(a.filter((x) => !b.includes(x)).length, b.filter((x) => !a.includes(x)).length);

// Belts are leather: black with black, brown with a close brown.
const isBlackLeather = (s: Swatch) => s.name === 'black' || (s.oklch[0] < 0.3 && s.oklch[1] < 0.03);
const leatherMatch = (a: Swatch, b: Swatch) =>
  (isBlackLeather(a) && isBlackLeather(b)) ||
  (a.family === 'earth' && b.family === 'earth' && deltaE(oklchToOklab(a.oklch), oklchToOklab(b.oklch)) <= BELT_MATCH_DE);

function overdueNote(pieces: Piece[]): string | null {
  const never = pieces.find((p) => p.c.days_since_worn === null);
  if (never) return `${never.c.name}: never worn yet`;
  const p = pieces.toSorted((a, b) => b.c.days_since_worn! - a.c.days_since_worn! || a.c.id - b.c.id)[0];
  const days = p?.c.days_since_worn ?? 0;
  if (!p || days < 14) return null;
  return days >= 35 ? `${p.c.name}: unworn ${Math.floor(days / 7)} weeks` : `${p.c.name}: last worn ${days} days ago`;
}

function fitNote(plan: TodayPlan): string {
  const place = Object.hasOwn(PLACES, plan.occasion) ? PLACES[plan.occasion]! : plan.occasion;
  const { min } = plan.formality;
  return min >= 4 ? `dressed up enough for ${place}` : min >= 3 ? `sharp enough for ${place}` : `relaxed enough for ${place}`;
}

/**
 * Up to `count` (default 3) complete outfits from the plan's candidates, best first. Each differs from
 * every earlier one in at least 2 core pieces. Never pairs an `avoid_pairs` pair and never repeats a
 * `recent_outfits` set. Returns [] when no top+bottom or one-piece is available.
 */
export function composeOutfits(plan: TodayPlan, opts: { count?: number } = {}): Suggestion[] {
  const count = opts.count ?? 3;
  const { slots } = plan;

  // Rotation: candidate scores (higher = more overdue) normalized across the plan. Negative scores
  // (worn yesterday) count as 0 so one outlier doesn't flatten everyone else.
  const raw = CORE.flatMap((s) => slots[s]).map((c) => Math.max(0, c.score));
  const lo = Math.min(...raw);
  const hi = Math.max(...raw);
  const piece = (slot: Category) => (c: Candidate): Piece => ({
    c,
    slot,
    palette: paletteOf(c),
    rotation: hi > lo ? (Math.max(0, c.score) - lo) / (hi - lo) : 1,
  });
  const [tops, bottoms, onePieces, outer, shoes, belts] = [
    slots.top.map(piece('top')),
    slots.bottom.map(piece('bottom')),
    slots.one_piece.map(piece('one_piece')),
    slots.outerwear.map(piece('outerwear')),
    slots.shoes.map(piece('shoes')),
    slots.accessory.filter((c) => c.subcategory.toLowerCase().includes('belt')).map(piece('accessory')),
  ];

  const avoid = new Set(plan.avoid_pairs.map(([a, b]) => keyOf([a, b])));
  const allowed = (ps: Piece[]) => ps.every((p, i) => ps.slice(i + 1).every((q) => !avoid.has(keyOf([p.c.id, q.c.id]))));
  const withPiece = (ps: Piece[], p: Piece) => [...ps, p].sort((a, b) => ORDER[a.slot] - ORDER[b.slot]);

  // 1. Bases: every top×bottom pair and every one-piece; keep the best few.
  const bases: Scored[] = [];
  for (const t of tops) for (const b of bottoms) if (allowed([t, b])) bases.push(evaluate([t, b], plan));
  for (const o of onePieces) bases.push(evaluate([o], plan));
  if (bases.length === 0 || count <= 0) return [];

  // 2. Shoes: the best few per base.
  const combos = best(bases, BASE_BEAM).flatMap((base) =>
    shoes.length === 0
      ? [base]
      : best(
          shoes.filter((s) => allowed([...base.pieces, s])).map((s) => evaluate(withPiece(base.pieces, s), plan)),
          SHOES_PER_BASE,
        ),
  );

  // 3. Outerwear: required when the weather calls for it; otherwise only a blazer or light layer for
  // dressier occasions, and only when it makes the outfit score higher.
  const needed = plan.need_outerwear && outer.length > 0;
  const layers = needed
    ? outer
    : plan.formality.min >= 3
      ? outer.filter((o) => o.c.subcategory.toLowerCase().includes('blazer') || o.c.warmth <= 2)
      : [];
  const outfits = combos.flatMap((combo) => {
    const layered = layers.filter((o) => allowed([...combo.pieces, o])).map((o) => evaluate(withPiece(combo.pieces, o), plan));
    if (needed) return layered;
    const top = best(layered, 1)[0];
    return [top && top.total > combo.total ? top : combo];
  });

  // 4. Hard rules on history, a small bonus for favorites, then rank. Sets are compared on core pieces
  // known to today's plan, so a watch or a piece that is now in the wash doesn't hide a repeat.
  const core = new Set(CORE.flatMap((s) => slots[s].map((c) => c.id)));
  const coreKey = (ids: number[]) => keyOf(ids.filter((id) => core.has(id)));
  const recent = new Set(plan.recent_outfits.map((o) => coreKey(o.item_ids)));
  const liked = new Set(plan.liked_outfits.map(coreKey));
  const ranked = best(
    outfits
      .filter((o) => !recent.has(keyOf(idsOf(o))))
      .map((o) => (liked.has(keyOf(idsOf(o))) ? { ...o, total: o.total + LIKED_BONUS } : o)),
    Infinity,
  );

  // 5. Diversity: each pick differs from every earlier pick in at least 2 core pieces.
  const picked: Scored[] = [];
  for (const o of ranked) {
    if (picked.length >= count) break;
    if (picked.every((p) => differ(idsOf(o), idsOf(p)) >= 2)) picked.push(o);
  }

  return picked.map((o) => {
    const ids = idsOf(o);
    const shoe = o.pieces.find((p) => p.slot === 'shoes');
    const bottom = o.pieces.find((p) => p.slot === 'bottom');
    const belt =
      shoe?.palette[0] && bottom && BELTED_BOTTOMS.test(bottom.c.subcategory.toLowerCase())
        ? belts.find((b) => b.palette[0] && leatherMatch(b.palette[0], shoe.palette[0]!) && allowed([...o.pieces, b]))
        : undefined;
    const why = [o.notes[0], overdueNote(o.pieces), liked.has(keyOf(ids)) ? 'one of your favorites' : null];
    if (o.scores.formality >= 0.8) why.push(fitNote(plan));
    const r = (x: number) => Number(x.toFixed(3));
    return {
      item_ids: belt ? [...ids, belt.c.id] : ids,
      score: r(o.total),
      scores: { rotation: r(o.scores.rotation), color: r(o.scores.color), formality: r(o.scores.formality), pattern: r(o.scores.pattern) },
      why: why.filter((w): w is string => !!w).slice(0, 3),
    };
  });
}
