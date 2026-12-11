import type { Category } from '@ootd/types.ts';

/** Where one piece sits on the flat-lay card, in percentages of the card. */
export interface LayBox {
  id: number;
  /** outer sits behind the top; side is the accessory column. */
  role: 'outer' | 'torso' | 'legs' | 'feet' | 'side';
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

const placed = (id: number, role: LayBox['role'], x: number, y: number, w: number, h: number, z: number): LayBox => ({ id, role, x, y, w, h, z });

/**
 * A tailor's flat lay: outerwear behind the top, trousers longest, shoes smaller and lower,
 * accessories in a short column at the side. One piece per category, except accessories.
 */
export function layOutfit(pieces: { id: number; category: Category }[]): LayBox[] {
  const first = (category: Category) => pieces.find((p) => p.category === category);
  const out: LayBox[] = [];
  const outer = first('outerwear');
  const one = first('one_piece');
  const top = first('top');
  const bottom = first('bottom');
  const shoes = first('shoes');
  if (outer) out.push(placed(outer.id, 'outer', one || top ? 10 : 16, 2, one || top ? 72 : 66, one || top ? 42 : 50, 1));
  if (one) out.push(placed(one.id, 'torso', 22, 5, 54, 72, 2));
  else if (top) out.push(placed(top.id, 'torso', 18, 6, 60, 42, 2));
  if (bottom) out.push(placed(bottom.id, 'legs', 26, 40, 46, 48, 3));
  if (shoes) out.push(placed(shoes.id, 'feet', 28, 78, 42, 18, 4));
  pieces
    .filter((p) => p.category === 'accessory')
    .forEach((p, i) => out.push(placed(p.id, 'side', 78, 8 + i * 20, 18, 16, 5)));
  return out;
}
