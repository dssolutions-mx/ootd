// Ranks complete outfits from today's plan with no AI: color harmony + rotation + formality + pattern.
// Pure and deterministic: same plan, same suggestions.
import { deltaE, oklchToOklab, outfitColorScore, swatchFromName } from './color.ts';
import type { Candidate, Category, Item, Mood, OutfitFeatures, Suggestion, Swatch, TodayPlan } from '../types.ts';

const WEIGHTS = { color: 0.4, rotation: 0.35, formality: 0.15, pattern: 0.1 };
const LIKED_BONUS = 0.05;
const CARRY_BONUS = 0.03; // per piece kept from the day's previous moment: fewer changes win close calls
const MAX_CHANGES = 2; // office → dinner: swap or add at most this many pieces
const MAX_LEARNED_BONUS = 0.15; // the learned bonus reorders close calls, never outweighs the rules
const MOOD_WEIGHT = 0.08; // a color mood reorders close outfits; it does not beat a clash
const BASE_BEAM = 30; // best top+bottom / one-piece bases kept before adding shoes
/** How many pieces per slot the search considers. Pick lists (TodayPlan.slots) are not capped. */
export const MAX_CANDIDATES_PER_SLOT = 12;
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
  party: 'a party',
  run: 'a run',
  training: 'training',
  travel: 'travel',
  outdoor: 'the outdoors',
};
const placeOf = (occasion: string) => (Object.hasOwn(PLACES, occasion) ? PLACES[occasion]! : occasion);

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
  const rotation = pieces.length ? pieces.reduce((s, p) => s + p.rotation, 0) / pieces.length : 0; // 0, not NaN: features must stay finite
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

const r3 = (x: number) => Number(x.toFixed(3));
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** What the learned model sees. Sub-scores are rounded exactly like Suggestion.scores. */
function features(o: Scored): OutfitFeatures {
  // The swatches the color score judges: each piece's main color plus any color covering a quarter of it.
  const swatches = o.pieces.flatMap((p) => p.palette.filter((s, i) => i === 0 || s.share >= 0.25));
  const hues: number[] = []; // accent hues, grouped within 25° as in outfitColorScore
  for (const s of swatches) if (!s.neutral && !hues.some((h) => hueGap(h, s.oklch[2]) <= 25)) hues.push(s.oklch[2]);
  const mains = o.pieces.flatMap((p) => p.palette.slice(0, 1));
  const lightness = (slot: Category) => o.pieces.find((p) => p.slot === slot)?.palette[0]?.oklch[0];
  const upper = lightness('top') ?? lightness('one_piece');
  const lower = lightness('bottom');
  return {
    color: r3(o.scores.color),
    rotation: r3(o.scores.rotation),
    formality: r3(o.scores.formality),
    pattern: r3(o.scores.pattern),
    accents: hues.length,
    tonal: mains.length >= 2 && mains.every((m) => m.oklch[1] >= 0.03 && hueGap(m.oklch[2], mains[0]!.oklch[2]) <= 30),
    neutral_only: swatches.length > 0 && hues.length === 0,
    contrast: upper !== undefined && lower !== undefined ? r3(Math.abs(upper - lower)) : 0,
    formality_mean: o.pieces.length ? r3(o.pieces.reduce((s, p) => s + p.c.formality, 0) / o.pieces.length) : 0,
    bold_patterns: o.pieces.filter((p) => BOLD.has(p.c.pattern)).length,
    families: [...new Set(swatches.map((s) => s.family))].sort(),
  };
}

/** Rotation 0..1: candidate scores (higher = more overdue) normalized across `candidates`. */
function rotationScale(candidates: Candidate[]): (c: Candidate) => number {
  // Negative scores (worn yesterday) count as 0 so one outlier doesn't flatten everyone else.
  const raw = candidates.map((c) => Math.max(0, c.score));
  const lo = Math.min(...raw);
  const hi = Math.max(...raw);
  return (c) => (hi > lo ? (Math.max(0, c.score) - lo) / (hi - lo) : 1);
}

/** The head of an already-ranked slot, plus any carried piece the cap would have dropped. */
function cappedForSearch(list: Candidate[], carry: ReadonlySet<number>): Candidate[] {
  const head = list.slice(0, MAX_CANDIDATES_PER_SLOT);
  if (carry.size === 0 || list.length <= head.length) return head;
  const seen = new Set(head.map((c) => c.id));
  for (const c of list) if (carry.has(c.id) && !seen.has(c.id)) head.push(c);
  return head;
}

const byOrder = (a: Piece, b: Piece) => ORDER[a.slot] - ORDER[b.slot];

/**
 * The OutfitFeatures the composer would compute for any set of ids, e.g. an outfit the owner put together.
 * Accessories are left out, as in scoring; pieces missing from the plan count as least overdue.
 */
export function featuresOf(plan: TodayPlan, itemIds: number[], items: Item[]): OutfitFeatures {
  const chosen = new Set(itemIds);
  const rotation = rotationScale(CORE.flatMap((s) => cappedForSearch(plan.slots[s], chosen)));
  const inPlan = new Map(CORE.flatMap((s) => plan.slots[s].map((c) => [c.id, c] as const)));
  const pieces = items
    .filter((i) => itemIds.includes(i.id) && CORE.includes(i.category))
    .map((i): Piece => {
      const c = inPlan.get(i.id) ?? { ...i, days_since_worn: null, wears_in_window: 0, score: 0 };
      return { c, slot: i.category, palette: paletteOf(c), rotation: inPlan.has(i.id) ? rotation(c) : 0 };
    })
    .sort((a, b) => byOrder(a, b) || a.c.id - b.c.id);
  return features(evaluate(pieces, plan));
}

const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

function carryNote(pieces: Piece[], prev: Set<number>, from: string): string {
  const kept = pieces.filter((p) => prev.has(p.c.id));
  const added = pieces.filter((p) => !prev.has(p.c.id));
  if (added.length === 0 && kept.length === prev.size) return `keep it on: everything from ${from} works`;
  const names = (ps: Piece[]) => listOf(ps.map((p) => p.c.name));
  return `keeps the ${names(kept)} from ${from}${added.length ? `; swaps in ${names(added)}` : ''}`;
}

const idsOf = (s: Scored) => s.pieces.map((p) => p.c.id);
const keyOf = (ids: number[]) => ids.toSorted((a, b) => a - b).join(',');
const best = <T extends Scored>(xs: T[], n: number) =>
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

/** 0..1: how well the outfit's main colors match the mood. 0.5 when there is nothing to judge. */
function moodFit(pieces: Piece[], mood: Mood): number {
  const mains = pieces.map((p) => paletteOf(p.c)[0]).filter((s): s is Swatch => !!s);
  if (mains.length === 0) return 0.5;
  const avg = (xs: number[]) => xs.reduce((s, n) => s + n, 0) / xs.length;
  const lightness = avg(mains.map((s) => s.oklch[0]));
  const chroma = avg(mains.map((s) => s.oklch[1]));
  if (mood === 'neutral') return avg(mains.map((s) => (s.neutral ? 1 : 0)));
  if (mood === 'earthy') return avg(mains.map((s) => (s.family === 'earth' ? 1 : 0)));
  if (mood === 'dark') return 1 - lightness;
  return Math.min(1, 0.35 * lightness + 0.65 * Math.min(chroma / 0.15, 1));
}

function fitNote(plan: TodayPlan): string {
  const place = placeOf(plan.occasion);
  const { min } = plan.formality;
  return min >= 4 ? `dressed up enough for ${place}` : min >= 3 ? `sharp enough for ${place}` : `relaxed enough for ${place}`;
}

/**
 * Up to `count` (default 3) complete outfits from the plan's candidates, best first. Each differs from
 * every earlier one in at least 2 core pieces. Never pairs an `avoid_pairs` pair and never repeats a
 * `recent_outfits` set. Returns [] when no top+bottom or one-piece is available.
 *
 * - `bonus`: the learned preference for an outfit, added to its score (clamped to ±0.15).
 * - `carry`: the core pieces of the day's previous outfit (`from` names its occasion). Every suggestion then
 *   keeps at least one of them and changes at most 2 pieces; kept ids are listed in `carried`. When no such
 *   outfit fits (dinner much dressier than the office), it composes from scratch with `carried: []`.
 */
export function composeOutfits(
  plan: TodayPlan,
  opts: {
    count?: number;
    bonus?: (features: OutfitFeatures, itemIds: number[]) => number;
    carry?: { item_ids: number[]; from?: string } | null;
  } = {},
): Suggestion[] {
  const count = opts.count ?? 3;
  const { slots } = plan;
  const carryIds = new Set(opts.carry?.item_ids ?? []);
  const take = (list: Candidate[]) => cappedForSearch(list, carryIds);
  const search = {
    top: take(slots.top),
    bottom: take(slots.bottom),
    one_piece: take(slots.one_piece),
    outerwear: take(slots.outerwear),
    shoes: take(slots.shoes),
    belt: take(slots.accessory.filter((c) => c.subcategory.toLowerCase().includes('belt'))),
  };
  // Scale rotation across the pieces the search can actually use, so a long pick list doesn't flatten it.
  const rotation = rotationScale([...search.top, ...search.bottom, ...search.one_piece, ...search.outerwear, ...search.shoes]);
  const piece = (slot: Category) => (c: Candidate): Piece => ({ c, slot, palette: paletteOf(c), rotation: rotation(c) });
  const [tops, bottoms, onePieces, outer, shoes, belts] = [
    search.top.map(piece('top')),
    search.bottom.map(piece('bottom')),
    search.one_piece.map(piece('one_piece')),
    search.outerwear.map(piece('outerwear')),
    search.shoes.map(piece('shoes')),
    search.belt.map(piece('accessory')),
  ];

  const avoid = new Set(plan.avoid_pairs.map(([a, b]) => keyOf([a, b])));
  const allowed = (ps: Piece[]) => ps.every((p, i) => ps.slice(i + 1).every((q) => !avoid.has(keyOf([p.c.id, q.c.id]))));
  const withPiece = (ps: Piece[], p: Piece) => [...ps, p].sort(byOrder);

  // Outerwear: required when the weather calls for it; otherwise only a blazer or light layer for
  // dressier occasions, and only when it makes the outfit score higher.
  const needed = plan.need_outerwear && outer.length > 0;
  const layers = needed
    ? outer
    : plan.formality.min >= 3
      ? outer.filter((o) => o.c.subcategory.toLowerCase().includes('blazer') || o.c.warmth <= 2)
      : [];

  function fromScratch(): Scored[] {
    // 1. Bases: every top×bottom pair and every one-piece; keep the best few.
    const bases: Scored[] = [];
    for (const t of tops) for (const b of bottoms) if (allowed([t, b])) bases.push(evaluate([t, b], plan));
    for (const o of onePieces) bases.push(evaluate([o], plan));

    // 2. Shoes: the best few per base.
    const combos = best(bases, BASE_BEAM).flatMap((base) =>
      shoes.length === 0
        ? [base]
        : best(
            shoes.filter((s) => allowed([...base.pieces, s])).map((s) => evaluate(withPiece(base.pieces, s), plan)),
            SHOES_PER_BASE,
          ),
    );

    // 3. Outerwear.
    return combos.flatMap((combo) => {
      const layered = layers.filter((o) => allowed([...combo.pieces, o])).map((o) => evaluate(withPiece(combo.pieces, o), plan));
      if (needed) return layered;
      const top = best(layered, 1)[0];
      return [top && top.total > combo.total ? top : combo];
    });
  }

  // Carry-over: every outfit within MAX_CHANGES of the previous one that keeps at least one of its pieces.
  // Pieces of the previous outfit missing from today's slots (too casual for dinner, say) count as changes.
  const accessories = new Set(slots.accessory.map((c) => c.id));
  const prevIds = [...new Set(opts.carry?.item_ids ?? [])].filter((id) => !accessories.has(id));
  const prev = new Set(prevIds);
  function carriedOver(): Scored[] {
    const bases = [...tops.flatMap((t) => bottoms.map((b) => [t, b])), ...onePieces.map((o) => [o])];
    const feet = shoes.length > 0 ? shoes.map((s) => [s]) : [[]];
    const over = needed ? outer.map((o) => [o]) : [[], ...outer.filter((o) => layers.includes(o) || prev.has(o.c.id)).map((o) => [o])];
    const out: Scored[] = [];
    for (const base of bases)
      for (const f of feet)
        for (const o of over) {
          const ps = [...base, ...o, ...f]; // already in ORDER: top, bottom, outerwear, shoes
          const ids = ps.map((p) => p.c.id);
          if (ids.some((id) => prev.has(id)) && differ(ids, prevIds) <= MAX_CHANGES && allowed(ps)) out.push(evaluate(ps, plan));
        }
    return out;
  }

  // 4. Hard rules on history, small bonuses (favorites, pieces kept, learned taste), then rank. Sets are compared
  // on core pieces known to today's plan, so a watch or a piece that is now in the wash doesn't hide a repeat.
  const core = new Set(CORE.flatMap((s) => slots[s].map((c) => c.id)));
  const coreKey = (ids: number[]) => keyOf(ids.filter((id) => core.has(id)));
  const recent = new Set(plan.recent_outfits.map((o) => coreKey(o.item_ids)));
  const liked = new Set(plan.liked_outfits.map(coreKey));
  const fresh = (xs: Scored[]) => xs.filter((o) => !recent.has(keyOf(idsOf(o))));
  const carried = prev.size > 0 ? fresh(carriedOver()) : [];
  const carrying = carried.length > 0;
  const learned = (b: number) => (Number.isFinite(b) ? Math.max(-MAX_LEARNED_BONUS, Math.min(MAX_LEARNED_BONUS, b)) : 0);
  const ranked = best(
    (carrying ? carried : fresh(fromScratch())).map((o) => {
      const ids = idsOf(o);
      const f = features(o);
      const kept = ids.filter((id) => carrying && prev.has(id));
      const mood = plan.override?.mood ?? null;
      const fit = mood ? moodFit(o.pieces, mood) : 0;
      const bonus = (liked.has(keyOf(ids)) ? LIKED_BONUS : 0) + CARRY_BONUS * kept.length + learned(opts.bonus?.(f, ids) ?? 0) + (mood ? MOOD_WEIGHT * (fit * 2 - 1) : 0);
      return { ...o, total: o.total + bonus, features: f, kept };
    }),
    Infinity,
  );

  // 5. Diversity: each pick differs from every earlier pick in at least 2 core pieces.
  const picked: typeof ranked = [];
  for (const o of ranked) {
    if (picked.length >= count) break;
    if (picked.every((p) => differ(idsOf(o), idsOf(p)) >= 2)) picked.push(o);
  }

  const from = opts.carry?.from ? placeOf(opts.carry.from) : 'earlier today';
  return picked.map((o) => {
    const ids = idsOf(o);
    const shoe = o.pieces.find((p) => p.slot === 'shoes');
    const bottom = o.pieces.find((p) => p.slot === 'bottom');
    const belt =
      shoe?.palette[0] && bottom && BELTED_BOTTOMS.test(bottom.c.subcategory.toLowerCase())
        ? belts.find((b) => b.palette[0] && leatherMatch(b.palette[0], shoe.palette[0]!) && allowed([...o.pieces, b]))
        : undefined;
    const why = [
      carrying ? carryNote(o.pieces, prev, from) : null,
      o.notes[0],
      overdueNote(o.pieces),
      liked.has(keyOf(ids)) ? 'one of your favorites' : null,
      plan.override?.mood && moodFit(o.pieces, plan.override.mood) >= 0.66 ? `${plan.override.mood} colors` : null,
    ];
    if (o.scores.formality >= 0.8) why.push(fitNote(plan));
    return {
      item_ids: belt ? [...ids, belt.c.id] : ids,
      score: r3(o.total),
      scores: { rotation: o.features.rotation, color: o.features.color, formality: o.features.formality, pattern: o.features.pattern },
      why: why.filter((w): w is string => !!w).slice(0, 3),
      features: o.features,
      carried: o.kept,
    };
  });
}
