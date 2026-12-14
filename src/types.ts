// Shared contract for every module. Field names match the database columns (snake_case) on purpose:
// rows flow from SQL to JSON output without a mapping layer.

export const CATEGORIES = ['top', 'bottom', 'one_piece', 'outerwear', 'shoes', 'accessory'] as const;
export type Category = (typeof CATEGORIES)[number];

export const PATTERNS = ['solid', 'stripe', 'check', 'print', 'texture', 'other'] as const;
export type Pattern = (typeof PATTERNS)[number];

export const SEASONS = ['spring', 'summer', 'fall', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** Dates are 'YYYY-MM-DD' strings in the owner's timezone; timestamps are ISO strings. */
export type DateString = string;

/**
 * One color of a garment, measured from its photo (see src/core/color.ts).
 * oklch = [lightness 0..1, chroma 0..~0.37, hue degrees 0..360).
 */
export interface Swatch {
  hex: string; // '#1f3a5f'
  name: string; // nearest named fashion color, e.g. 'navy'
  family: string; // hue family from the named palette, e.g. 'blue', 'neutral', 'earth'
  neutral: boolean; // fashion-neutral: black, white, grey, navy, beige, camel, brown, denim, olive…
  share: number; // 0..1 of the garment's pixels; a palette's shares sum to ~1
  oklch: [number, number, number];
}

export interface Item {
  id: number;
  name: string;
  category: Category;
  subcategory: string;
  colors: string[]; // main color first; the palette's names when a palette exists
  palette: Swatch[]; // measured colors, main first; [] when not measured
  pattern: Pattern;
  formality: number; // 1 (gym/lounge) .. 5 (suit)
  warmth: number; // 1 (very light) .. 5 (heavy coat)
  seasons: Season[]; // empty = all seasons
  wears_before_wash: number | null; // null = never needs washing (shoes, belts)
  wears_since_wash: number;
  status: 'active' | 'retired';
  photo_pathname: string | null;
  notes: string | null;
  created_at: string;
  // Derived from the wear log by the repo, never stored:
  last_worn_on: DateString | null;
  wear_count: number; // all-time
}

/** What an agent sends to `ootd add`. Everything the repo can default is optional. */
export interface NewItem {
  name: string;
  category: Category;
  subcategory: string;
  colors: string[]; // may be omitted on `ootd add` when --photo is given: derived from the measured palette
  palette?: Swatch[]; // default [] (or measured from --photo)
  pattern?: Pattern; // default 'solid'
  formality: number;
  warmth: number;
  seasons?: Season[]; // default []
  wears_before_wash?: number | null; // default from settings.wash_defaults
  notes?: string | null;
}

export type ItemPatch = Partial<NewItem> & { status?: Item['status']; wears_since_wash?: number };

export interface Weather {
  date: DateString;
  temp_max_c: number;
  temp_min_c: number;
  precipitation_probability: number; // 0..100
  weather_code: number; // WMO code from Open-Meteo
  summary: string; // e.g. "clear", "rain showers"
}

export interface Outfit {
  id: number;
  worn_on: DateString;
  occasion: string;
  weather: Weather | null;
  liked: boolean;
  item_ids: number[];
  created_at: string;
}

/** item_b null = "not this item today" (applies only on rejected_on); otherwise a pairing to avoid from now on. */
export interface Rejection {
  id: number;
  item_a: number;
  item_b: number | null;
  rejected_on: DateString;
}

export interface City {
  name: string;
  latitude: number;
  longitude: number;
  timezone: string; // IANA, e.g. "Europe/Lisbon"
}

export interface OccasionDef {
  min: number;
  max: number;
  /** Sportswear moment (gym, run): a full change in and out; nothing carries over. */
  active?: boolean;
  /** Judged on the evening temperature (mean of the day's low and high) instead of the high. */
  evening?: boolean;
}

export interface Settings {
  city: City | null;
  /** The usual day for each weekday: its moments in order, e.g. ["gym", "office"]. (A legacy single string means one moment.) */
  routine: Record<Weekday, string[]>;
  /** Per occasion: allowed formality range, plus how the moment behaves. Unknown occasions fall back to 'casual'. */
  occasions: Record<string, OccasionDef>;
  /** Wears before washing, keyed by lowercase subcategory first, then by category. null = never. */
  wash_defaults: Record<string, number | null>;
  /** Ordered by max_temp_c ascending; the first band whose max_temp_c >= the day's high applies. */
  warmth_bands: { max_temp_c: number; warmth: [number, number]; outerwear: boolean }[];
  /** Rain chance (%) at or above which outerwear is suggested regardless of temperature. */
  rain_outerwear_threshold: number;
  /** Don't repeat the same full outfit within this many days. */
  repeat_window_days: number;
  /** Window for "wears in the last N days" and the "unworn" report. */
  neglect_window_days: number;
}

export interface Db {
  readonly kind: 'pglite' | 'neon';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

export interface PhotoStore {
  readonly kind: 'local' | 'blob';
  /** Downscales (longest side 1024px, JPEG) and stores the image; returns the pathname to save on the item. */
  put(itemId: number, image: Buffer): Promise<string>;
  /** A link an agent can show the owner: a file path for local, a temporary URL for blob. */
  link(pathname: string): Promise<string>;
  /** The stored JPEG bytes (for serving through an authenticated route); null if missing. */
  read(pathname: string): Promise<Buffer | null>;
  remove(pathname: string): Promise<void>;
}

// ---- rules output (src/core/rules.ts) ----

export interface Candidate {
  id: number;
  name: string;
  subcategory: string;
  colors: string[];
  pattern: Pattern;
  formality: number;
  warmth: number;
  palette: Swatch[];
  days_since_worn: number | null; // null = never worn
  wears_in_window: number;
  score: number; // higher = more overdue; candidates are sorted by it, descending, with a per-date tie-break
}

/** A complete outfit proposed by src/core/compose.ts. */
/** What the composer knows about a candidate outfit; also the input of the learned preference model. */
export interface OutfitFeatures {
  color: number; // 0..1 sub-scores, as in Suggestion.scores
  rotation: number;
  formality: number;
  pattern: number;
  accents: number; // distinct non-neutral hues
  tonal: boolean; // one hue family across the pieces
  neutral_only: boolean;
  contrast: number; // lightness difference between the top (or one-piece) and the bottom, 0..1
  formality_mean: number; // 1..5
  bold_patterns: number; // stripe, check, print
  families: string[]; // distinct color families present, sorted
}

export interface Suggestion {
  item_ids: number[]; // top+bottom or one_piece, shoes, outerwear when needed, optional accessories
  score: number; // higher is better
  scores: { rotation: number; color: number; formality: number; pattern: number };
  why: string[]; // short human reasons, e.g. "navy + grey: a classic neutral base"
  features: OutfitFeatures;
  /** Pieces kept from the day's previous moment (office → dinner); [] otherwise. */
  carried: number[];
}

export const MOODS = ['neutral', 'earthy', 'dark', 'bright'] as const;
export type Mood = (typeof MOODS)[number];

/**
 * Tweaks for one moment of one day. A null field means "use the occasion / the forecast".
 * Stored per date and occasion, so a later look at that moment dresses the same way.
 */
export interface MomentOverride {
  formality_min: number | null;
  formality_max: number | null;
  /** Air temperature to dress for, instead of the forecast. */
  temp_c: number | null;
  /** Rain chance 0–100, instead of the forecast. */
  rain: number | null;
  mood: Mood | null;
}

export interface TodayPlan {
  date: DateString;
  weekday: Weekday;
  occasion: string;
  formality: { min: number; max: number };
  warmth: [number, number];
  weather: Weather | null;
  /** Present when planned by planToday. Hand-built plans in tests can omit it. */
  override?: MomentOverride;
  need_outerwear: boolean;
  slots: Record<Category, Candidate[]>;
  /** Full outfits worn inside repeat_window_days: don't propose the same set again. */
  recent_outfits: { worn_on: DateString; item_ids: number[] }[];
  liked_outfits: number[][];
  avoid_pairs: [number, number][];
  excluded: { dirty: number; season: number; warmth: number; formality: number; rejected_today: number };
  /** Ranked complete outfits; the agent (or the web app) shows the first and keeps the rest for "another". */
  suggestions: Suggestion[];
}

export interface Report {
  date: DateString;
  window_days: number;
  totals: { active: number; worn_in_window: number; never_worn: number; waiting_for_wash: number };
  unworn_in_window: { id: number; name: string; last_worn_on: DateString | null }[];
  never_worn: { id: number; name: string }[];
  most_worn: { id: number; name: string; wears: number }[]; // top 5 in the last 30 days
  waiting_for_wash: { id: number; name: string }[];
}

// ---- day plans (several outfits a day) ----

/** One moment of the day: its own candidates and suggestions, and what was logged for it. */
export interface MomentPlan extends TodayPlan {
  /** The outfit already logged for this moment today, if any. */
  worn: Outfit | null;
  /** The previous moment this one carries over from (office → dinner), or null for a full change. */
  carry_from: string | null;
  active: boolean;
  evening: boolean;
}

export interface DayPlan {
  date: DateString;
  weekday: Weekday;
  weather: Weather | null;
  /** The moments in order, e.g. ["gym", "office", "dinner"]: today's override if set, else the routine. */
  occasions: string[];
  /** True when today's moments were changed from the routine. */
  custom: boolean;
  moments: MomentPlan[];
}

// ---- learning ----

export type FeedbackKind = 'chosen' | 'passed' | 'liked' | 'rejected_item' | 'rejected_pair' | 'too_cold' | 'too_warm';

/** A Gaussian belief about one weight: mean and precision (1 / variance). */
export interface Belief {
  mean: number;
  precision: number;
}

/** The owner's learned taste. Stored as one JSON document; versioned so it can evolve. */
export interface Preferences {
  version: 1;
  /** Weights over OutfitFeatures-derived inputs (see learn.ts for the names). */
  weights: Record<string, Belief>;
  /** Per-item bias, keyed by item id. */
  items: Record<string, Belief>;
  /** Pairwise comparisons learned from, for the confidence ramp. */
  signals: number;
  /** Learned from "too cold"/"too warm": °C subtracted from the forecast before choosing warmth (positive = runs cold). */
  comfort_offset_c: number;
  updated_at: string;
}
