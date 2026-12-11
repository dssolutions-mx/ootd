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

export interface Item {
  id: number;
  name: string;
  category: Category;
  subcategory: string;
  colors: string[]; // main color first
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
  colors: string[];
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
  timezone: string; // IANA, e.g. "America/Monterrey"
}

export interface Settings {
  city: City | null;
  /** Occasion for each weekday when the owner doesn't say otherwise. */
  routine: Record<Weekday, string>;
  /** Allowed formality range per occasion. Unknown occasions fall back to 'casual'. */
  occasions: Record<string, { min: number; max: number }>;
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
  days_since_worn: number | null; // null = never worn
  wears_in_window: number;
  score: number; // higher = more overdue; candidates are sorted by it, descending
}

export interface TodayPlan {
  date: DateString;
  weekday: Weekday;
  occasion: string;
  formality: { min: number; max: number };
  warmth: [number, number];
  weather: Weather | null;
  need_outerwear: boolean;
  slots: Record<Category, Candidate[]>;
  /** Full outfits worn inside repeat_window_days: don't propose the same set again. */
  recent_outfits: { worn_on: DateString; item_ids: number[] }[];
  liked_outfits: number[][];
  avoid_pairs: [number, number][];
  excluded: { dirty: number; season: number; warmth: number; formality: number; rejected_today: number };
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
