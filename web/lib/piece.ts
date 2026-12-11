import type { Category, Item, Pattern, Swatch } from '@ootd/types.ts';

/** What the UI needs to show a garment. Built on the server by toPiece(); safe to pass to client components. */
export interface Piece {
  id: number;
  name: string;
  category: Category;
  subcategory: string;
  pattern: Pattern;
  /** The measured palette, or an estimate from the item's color names when it has none. */
  swatches: Swatch[];
  measured: boolean;
  photo: string | null;
  /** Transparent cutout when one was stored; otherwise the flat lay uses `photo`. */
  cutout: string | null;
  lastWorn: string | null;
  daysSince: number | null;
  wearCount: number;
  dirty: boolean;
  status: Item['status'];
}

export const CATEGORY_LABEL: Record<Category, { one: string; many: string }> = {
  top: { one: 'Top', many: 'Tops' },
  bottom: { one: 'Bottom', many: 'Bottoms' },
  one_piece: { one: 'One-piece', many: 'One-pieces' },
  outerwear: { one: 'Outerwear', many: 'Outerwear' },
  shoes: { one: 'Shoes', many: 'Shoes' },
  accessory: { one: 'Accessory', many: 'Accessories' },
};

/** Head-to-toe order, used wherever an outfit is laid out. */
export const BODY_ORDER: Category[] = ['outerwear', 'top', 'one_piece', 'bottom', 'shoes', 'accessory'];

export const byBody = (a: Piece, b: Piece) => BODY_ORDER.indexOf(a.category) - BODY_ORDER.indexOf(b.category);

export function lastWornText(p: Pick<Piece, 'daysSince'>): string {
  const d = p.daysSince;
  if (d === null) return 'Never worn';
  if (d <= 0) return 'Worn today';
  if (d === 1) return 'Worn yesterday';
  if (d < 14) return `Worn ${d} days ago`;
  if (d < 60) return `Last worn ${Math.round(d / 7)} weeks ago`;
  return `Last worn ${Math.round(d / 30)} months ago`;
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
