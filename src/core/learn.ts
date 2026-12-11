// The learning layer: what the owner picks, passes over, likes and rejects becomes a small preference model
// that nudges the composer's ranking. Pure and deterministic, no dependencies: runs in Node and the browser.
//
// Model (Bayesian Bradley–Terry): an outfit's learned score is s(o) = Σ_k w_k·x_k(o) + Σ_{i∈o} b_i, with
// x = featureVector(o) and b a per-item bias, and P(owner picks a over b) = σ(s(a) − s(b)). Every weight and
// bias has an independent Gaussian belief N(mean, 1/precision), updated online by one Laplace step per signal
// (see `observe`). No training runs, nothing to ship.
import type { Belief, DateString, FeedbackKind, OutfitFeatures, Preferences } from '../types.ts';

const BONUS_CAP = 0.15; // enough to reorder close calls, never to beat a hard rule
const RAMP_SIGNALS = 30; // the bonus grows from 0 to full over this many signals (a signal of weight w counts w)
const EXPLORE_SD = 0.5; // Thompson draws use half the posterior sd: enough to try uncertain tastes, not to reshuffle the top pick daily
const ITEM_PRIOR: Belief = { mean: 0, precision: 4 }; // sd 0.5: one item shouldn't outweigh a whole style
const LIKE_WEIGHT = 1;
const SKIP_WEIGHT = 0.5; // "not this piece today" is a mild signal: one skip isn't hatred
export const COMFORT_MAX_C = 6;
const EXPLAIN_MIN_SIGNALS = 10;
const EXPLAIN_MIN_Z = 2; // |mean| ≥ 2 standard deviations

/**
 * One model input: a 0..1 quantity of the outfit minus its value in a typical outfit, so every input spans 1
 * and the zero vector is "a typical outfit". Pairwise learning only sees differences (the offsets cancel);
 * a like is learned as liked-vs-typical, so what every outfit has (neutrals, no clash) isn't pushed up on
 * every like until the tanh saturates and the bonus stops telling outfits apart.
 */
interface Input {
  name: string;
  raw: (f: OutfitFeatures) => number;
  typical: number;
  prior?: number; // precision of the weight before any signal; default 1 (sd 1)
  says?: [string, string]; // plain-English statement when the weight is clearly positive / negative
}

const FAMILY_INPUT = new Map([['neutral', 'neutral'], ['earth', 'earth'], ['blue', 'blue'], ['green', 'green'], ['red', 'red_pink'], ['pink', 'red_pink']]);
const fam = (input: string) => (f: OutfitFeatures) => +f.families.some((x) => (FAMILY_INPUT.get(x) ?? 'other') === input);

const INPUTS: Input[] = [
  // The composer's own sub-scores. They already drive the ranking, and comparisons only happen when the owner
  // picks something ranked lower, so they're the inputs most skewed by that selection: a tighter prior (a small
  // correction, not a rewrite) and never explained.
  { name: 'color', raw: (f) => f.color, typical: 0.7, prior: 4 },
  { name: 'rotation', raw: (f) => f.rotation, typical: 0.5, prior: 4 },
  { name: 'formality', raw: (f) => f.formality, typical: 0.9, prior: 4 },
  { name: 'pattern', raw: (f) => f.pattern, typical: 1, prior: 4 },
  { name: 'accents_0', raw: (f) => +(f.accents === 0), typical: 0.35, says: ['You like outfits with no accent color', 'You like a bit of color in your outfits'] },
  { name: 'accents_1', raw: (f) => +(f.accents === 1), typical: 0.45, says: ['You like a single accent color over neutrals', 'You rarely pick a single accent color'] },
  { name: 'accents_2plus', raw: (f) => +(f.accents >= 2), typical: 0.2, says: ['You enjoy several colors at once', 'You rarely mix several accent colors'] },
  { name: 'tonal', raw: (f) => +f.tonal, typical: 0.2, says: ['You lean toward tonal outfits', 'You rarely pick tonal outfits'] },
  { name: 'neutral_only', raw: (f) => +f.neutral_only, typical: 0.35, says: ['You lean toward all-neutral outfits', 'You like some color beyond neutrals'] },
  { name: 'contrast', raw: (f) => f.contrast, typical: 0.3, says: ['You like a strong light/dark contrast', 'You prefer a soft contrast between top and bottom'] },
  { name: 'formality_mean', raw: (f) => (f.formality_mean - 1) / 4, typical: 0.5, says: ['You lean dressier', 'You lean more casual'] },
  { name: 'bold_pattern', raw: (f) => +(f.bold_patterns > 0), typical: 0.2, says: ['You like bold patterns', 'You rarely pick bold patterns'] },
  { name: 'fam_neutral', raw: fam('neutral'), typical: 0.9, says: ['You reach for black, white and grey', 'You tend to skip black, white and grey'] },
  { name: 'fam_earth', raw: fam('earth'), typical: 0.3, says: ['You like earth tones', 'You rarely pick earth tones'] },
  { name: 'fam_blue', raw: fam('blue'), typical: 0.5, says: ['You like blues', 'You rarely pick blues'] },
  { name: 'fam_green', raw: fam('green'), typical: 0.15, says: ['You like greens', 'You rarely pick greens'] },
  { name: 'fam_red_pink', raw: fam('red_pink'), typical: 0.15, says: ['You like reds and pinks', 'You rarely pick reds or pinks'] },
  { name: 'fam_other', raw: fam('other'), typical: 0.15, says: ['You like yellow, orange, purple and teal', 'You rarely pick yellow, orange, purple or teal'] },
];

export const FEATURE_NAMES: readonly string[] = INPUTS.map((i) => i.name);

const PRIORS: Record<string, Belief> = Object.fromEntries(INPUTS.map((i) => [i.name, { mean: 0, precision: i.prior ?? 1 }]));
type Table = 'weights' | 'items';
const belief = (prefs: Preferences, table: Table, key: string): Belief =>
  prefs[table][key] ?? (table === 'items' ? ITEM_PRIOR : PRIORS[key]!);

/** The model's inputs for an outfit, each in [-1, 1]. A missing or non-finite feature reads as typical (0), never NaN. */
export function featureVector(f: OutfitFeatures): Record<string, number> {
  return Object.fromEntries(
    INPUTS.map((i) => {
      const v = i.raw(f);
      return [i.name, Number.isFinite(v) ? Math.min(1, Math.max(0, v)) - i.typical : 0];
    }),
  );
}

/** Before any signal: every belief at its prior, no comfort offset. */
export function emptyPreferences(now: string = new Date().toISOString()): Preferences {
  return { version: 1, weights: { ...PRIORS }, items: {}, signals: 0, comfort_offset_c: 0, updated_at: now };
}

/**
 * One online Laplace (Newton) step for the observation "the side with inputs +x beat the side with −x",
 * where x holds input differences (weights) and ±1 for each item on one side only (items):
 *   z = Σ μ_i x_i,  p = σ(z),  c = weight·p(1−p),  s² = Σ x_i²/τ_i
 *   μ_i ← μ_i + weight·(1−p)·(x_i/τ_i) / (1 + c·s²)    (gradient × variance; the shared damping is the exact
 *                                                       Sherman–Morrison inverse of the rank-1 Hessian, so many
 *                                                       inputs moving at once don't overshoot)
 *   τ_i ← τ_i + c·x_i²                                  (diagonal of the new Hessian)
 * `weight` scales the likelihood (0.5 = half a comparison) and counts `weight` toward `signals`. Inputs with x_i = 0 are untouched.
 */
function observe(prefs: Preferences, x: Record<Table, Record<string, number>>, weight: number): Preferences {
  const terms = (['weights', 'items'] as const).flatMap((table) =>
    Object.entries(x[table])
      .filter(([, v]) => v !== 0)
      .map(([key, v]) => ({ table, key, v, b: belief(prefs, table, key) })),
  );
  let z = 0;
  let s2 = 0;
  for (const t of terms) {
    z += t.b.mean * t.v;
    s2 += (t.v * t.v) / t.b.precision;
  }
  const p = 1 / (1 + Math.exp(-z));
  const c = weight * p * (1 - p);
  const k = (weight * (1 - p)) / (1 + c * s2);
  const next = { ...prefs, weights: { ...prefs.weights }, items: { ...prefs.items }, signals: prefs.signals + weight };
  for (const t of terms) next[t.table][t.key] = { mean: t.b.mean + (k * t.v) / t.b.precision, precision: t.b.precision + c * t.v * t.v };
  return next;
}

type Side = { features: OutfitFeatures; item_ids: number[] };

/** The owner preferred `winner` over `loser`. Items both share cancel out. Returns a new object. */
export function updatePairwise(prefs: Preferences, winner: Side, loser: Side, weight = 1): Preferences {
  const a = featureVector(winner.features);
  const b = featureVector(loser.features);
  const w = new Set(winner.item_ids);
  const l = new Set(loser.item_ids);
  const items: Record<string, number> = {};
  for (const id of w) if (!l.has(id)) items[id] = 1;
  for (const id of l) if (!w.has(id)) items[id] = -1;
  return observe(prefs, { weights: Object.fromEntries(FEATURE_NAMES.map((n) => [n, a[n]! - b[n]!])), items }, weight);
}

/**
 * Item inputs for `ids` (±1 each) against as many average pieces: every other known piece takes ∓its share.
 * Keeps the biases zero-mean (unseen pieces, at the prior 0, stay average); without it every like lifts all
 * outfits together until the tanh saturates and the bonus stops telling them apart.
 */
function againstAverage(prefs: Preferences, ids: number[], sign: 1 | -1): Record<string, number> {
  const own = new Set(ids.map(String));
  const others = Object.keys(prefs.items).filter((id) => !own.has(id));
  const x: Record<string, number> = {};
  for (const id of others) x[id] = (-sign * own.size) / others.length;
  for (const id of own) x[id] = sign;
  return x;
}

/** A liked outfit beat a typical outfit (the zero input vector) made of average pieces. */
export function updateLiked(prefs: Preferences, outfit: Side): Preferences {
  return observe(prefs, { weights: featureVector(outfit.features), items: againstAverage(prefs, outfit.item_ids, 1) }, LIKE_WEIGHT);
}

/** "Not this piece": the same outfit with an average piece instead would have won, at half weight. Only item biases move. */
export function updateRejectedItem(prefs: Preferences, itemId: number): Preferences {
  return observe(prefs, { weights: {}, items: againstAverage(prefs, [itemId], -1) }, SKIP_WEIGHT);
}

/** ±1°C per report, clamped to ±6. Positive = runs cold: the day is treated as colder than forecast. */
export function updateComfort(prefs: Preferences, feel: 'too_cold' | 'too_warm'): Preferences {
  const c = prefs.comfort_offset_c + (feel === 'too_cold' ? 1 : -1);
  return { ...prefs, comfort_offset_c: Math.max(-COMFORT_MAX_C, Math.min(COMFORT_MAX_C, c)) };
}

/** A standard normal draw that depends only on `key` (FNV-1a → mulberry32 → Box–Muller): order-independent. */
function normal(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  const next = () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const u = 1 - next(); // (0, 1]
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
}

/**
 * The composer's `bonus(features, itemIds)`: BONUS_CAP · min(1, signals/30) · tanh(w·x + Σ item biases), so
 * |bonus| ≤ 0.15. Undefined before any signal (day one is the rules alone). With `explore` (default), weights
 * are a tempered Thompson sample from N(mean, (0.5 sd)²), keyed by `seed` (the app passes `${date}:${occasion}`):
 * same seed, same draws. Without it, the means.
 */
export function preferenceBonus(
  prefs: Preferences,
  opts: { seed?: string; explore?: boolean } = {},
): ((features: OutfitFeatures, itemIds: number[]) => number) | undefined {
  if (!(prefs.signals > 0)) return undefined;
  const scale = BONUS_CAP * Math.min(1, prefs.signals / RAMP_SIGNALS);
  const explore = opts.explore ?? true;
  const draw = (table: Table, key: string) => {
    const b = belief(prefs, table, key);
    return explore ? b.mean + (EXPLORE_SD * normal(`${opts.seed ?? ''}|${table}|${key}`)) / Math.sqrt(b.precision) : b.mean;
  };
  const w = Object.fromEntries(FEATURE_NAMES.map((n) => [n, draw('weights', n)]));
  const bias = new Map<number, number>(); // drawn on first use; per-key seeding keeps it the same as drawing all upfront
  return (features, itemIds) => {
    const x = featureVector(features);
    let s = 0;
    for (const n of FEATURE_NAMES) s += w[n]! * x[n]!;
    for (const id of new Set(itemIds)) {
      if (!bias.has(id)) bias.set(id, draw('items', String(id)));
      s += bias.get(id)!;
    }
    return scale * Math.tanh(s);
  };
}

/** Up to 3 plain sentences, only for weights at least 2 sd from zero after ≥ 10 signals, plus comfort at ≥ 2°C. */
export function explainPreferences(prefs: Preferences): string[] {
  const comfort =
    prefs.comfort_offset_c >= 2 ? ['You run cold, so outfits are a touch warmer']
    : prefs.comfort_offset_c <= -2 ? ['You run warm, so outfits are a touch lighter']
    : [];
  const taste =
    prefs.signals < EXPLAIN_MIN_SIGNALS ? []
    : INPUTS.filter((i) => i.says)
        .map((i) => {
          const b = belief(prefs, 'weights', i.name);
          return { says: i.says!, z: b.mean * Math.sqrt(b.precision) };
        })
        .filter((t) => Math.abs(t.z) >= EXPLAIN_MIN_Z)
        .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
        .map((t) => t.says[t.z > 0 ? 0 : 1]);
  return [...comfort, ...taste].slice(0, 3);
}

/**
 * One stored signal (see learn-store.ts), the shape `replay` consumes.
 * - chosen: `item_ids`/`features` were preferred over `against`, at `weight` (0.5 = "wore their own").
 * - passed: the mirror: `item_ids`/`features` lost to `against`.
 * - liked: `features` required. rejected_item: `item_ids` = [id]. rejected_pair: [a, b], recorded only.
 * - too_cold / too_warm: comfort only.
 */
export interface FeedbackEvent {
  date: DateString;
  occasion: string | null;
  kind: FeedbackKind;
  item_ids: number[];
  features: OutfitFeatures | null;
  against?: Side | null;
  weight?: number; // pairwise only; default 1
}

/** Applies one event exactly as the incremental update functions do. Events missing what they need are skipped. */
export function applyFeedback(prefs: Preferences, e: FeedbackEvent): Preferences {
  const self = e.features && { item_ids: e.item_ids, features: e.features };
  switch (e.kind) {
    case 'chosen':
      return self && e.against ? updatePairwise(prefs, self, e.against, e.weight ?? 1) : prefs;
    case 'passed':
      return self && e.against ? updatePairwise(prefs, e.against, self, e.weight ?? 1) : prefs;
    case 'liked':
      return self ? updateLiked(prefs, self) : prefs;
    case 'rejected_item':
      return e.item_ids.reduce((p, id) => updateRejectedItem(p, id), prefs);
    case 'too_cold':
    case 'too_warm':
      return updateComfort(prefs, e.kind);
    default:
      return prefs; // rejected_pair is already a hard avoid-pair in the rules: kept for the record, no model change
  }
}

/** Rebuilds the preferences from the feedback log, oldest first (e.g. after the model's math changes). */
export function replay(events: FeedbackEvent[], now?: string): Preferences {
  return events.reduce(applyFeedback, emptyPreferences(now));
}
