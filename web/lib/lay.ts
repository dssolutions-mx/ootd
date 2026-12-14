import type { Category, Pattern, Swatch } from '../../src/types.ts';

export type OuterKind = 'coat' | 'blazer' | 'cardigan' | 'jacket';
export type TopKind = 'quarter-zip' | 'hoodie' | 'polo' | 'shirt' | 'blouse' | 'tank' | 'sweater' | 't-shirt';
export type OnePieceKind = 'jumpsuit' | 'dress';
export type BottomKind = 'shorts' | 'skirt' | 'jeans' | 'trousers' | 'leggings' | 'chinos';
export type ShoeKind = 'boots' | 'sneakers' | 'sandals' | 'loafers';
export type AccessoryKind = 'belt' | 'watch' | 'bag' | 'hat' | 'swatch';

export interface LayInput {
  id: number;
  name: string;
  category: Category;
  subcategory: string;
  pattern?: Pattern;
  swatches?: Swatch[];
  photo?: string | null;
}

export interface GarmentTone {
  primary: string;
  secondary: string;
  stroke: string;
  stitch: string;
  shadow: string;
  isLight: boolean;
}

const DEFAULT_HEX = '#a7a29a';

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const n = Number.parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(n) || clean.length < 6) return [167, 162, 154];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(r: number, g: number, b: number): string {
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function shiftHex(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  if (amount >= 0) return toHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
  const f = 1 + amount;
  return toHex(r * f, g * f, b * f);
}

function relLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Adaptive fill, secondary pattern thread, seam stroke and fold shadow from a piece's measured swatches. */
export function garmentTone(swatches: Swatch[] | undefined, jeans = false): GarmentTone {
  const primary = swatches?.[0]?.hex ?? DEFAULT_HEX;
  const lum = relLuminance(primary);
  const light = lum > 0.3;
  const secondary = swatches?.[1]?.hex ?? (light ? '#1a1917' : '#f5f3ee');
  const stroke = lum < 0.045 ? 'rgb(255 255 255 / 0.26)' : lum > 0.68 ? 'rgb(26 25 23 / 0.25)' : 'rgb(26 25 23 / 0.34)';
  const neutralStitch = lum < 0.045 ? 'rgb(255 255 255 / 0.19)' : lum > 0.68 ? 'rgb(26 25 23 / 0.18)' : 'rgb(26 25 23 / 0.24)';
  const stitch = jeans && lum < 0.35 ? '#c89b62' : neutralStitch;
  const shadow = lum < 0.04 ? shiftHex(primary, 0.12) : shiftHex(primary, -0.24);
  return { primary, secondary, stroke, stitch, shadow, isLight: light };
}

const textOf = (p: Pick<LayInput, 'subcategory' | 'name'>) => `${p.subcategory} ${p.name}`.toLowerCase();

export function classifyOuter(p: Pick<LayInput, 'subcategory' | 'name'>): OuterKind {
  const t = textOf(p);
  if (/\b(coat|overcoat|trench|parka|peacoat|mac|topcoat)\b/.test(t)) return 'coat';
  if (/\b(blazer|suit|sport\s*coat)\b/.test(t)) return 'blazer';
  if (/\b(cardigan|overshirt|shacket)\b/.test(t)) return 'cardigan';
  return 'jacket';
}

export function classifyTop(p: Pick<LayInput, 'subcategory' | 'name'>): TopKind {
  const t = textOf(p);
  if (/\b(quarter[\s-]*zip|half[\s-]*zip|1\/4[\s-]*zip|q[\s-]*zip|mock[\s-]*neck)\b/.test(t)) return 'quarter-zip';
  if (/\b(hoodie|hooded|sweatshirt)\b/.test(t)) return 'hoodie';
  if (/\bpolo\b/.test(t)) return 'polo';
  if (/\bblouse\b/.test(t)) return 'blouse';
  if (/\b(tank|camisole|cami|singlet|sleeveless)\b/.test(t)) return 'tank';
  // Match dress/casual shirts before generic tees, excluding t-shirt / sweatshirt / undershirt.
  if (/(?:^|\s)(?!t[\s-]*shirt|tee\b|sweatshirt|undershirt)(shirt|oxford|flannel|chambray|poplin|dress\s+shirt|button)\b/.test(t)) {
    return 'shirt';
  }
  if (/\b(sweater|knit|merino|cashmere|crewneck|pullover|jumper|turtleneck|cardigan)\b/.test(t)) return 'sweater';
  return 't-shirt';
}

export function classifyOnePiece(p: Pick<LayInput, 'subcategory' | 'name'>): OnePieceKind {
  return /\b(jumpsuit|romper|overall)\b/.test(textOf(p)) ? 'jumpsuit' : 'dress';
}

export function classifyBottom(p: Pick<LayInput, 'subcategory' | 'name'>): BottomKind {
  const t = textOf(p);
  if (/\bshorts?\b/.test(t)) return 'shorts';
  if (/\bskirt\b/.test(t)) return 'skirt';
  if (/\b(jeans?|denim)\b/.test(t)) return 'jeans';
  if (/\b(leggings?|joggers?|sweatpants?|track)\b/.test(t)) return 'leggings';
  if (/\b(trousers?|slacks|wool|pleat|dress\s*pants?)\b/.test(t)) return 'trousers';
  return 'chinos';
}

export function classifyShoes(p: Pick<LayInput, 'subcategory' | 'name'>): ShoeKind {
  const t = textOf(p);
  if (/\b(boots?|chelsea|chukka|desert)\b/.test(t)) return 'boots';
  if (/\b(sneakers?|trainers?|runners?|running|athletic|tennis|canvas)\b/.test(t)) return 'sneakers';
  if (/\b(sandals?|slides?|espadrilles?|mules?)\b/.test(t)) return 'sandals';
  return 'loafers';
}

export function classifyAccessory(p: Pick<LayInput, 'subcategory' | 'name'>): AccessoryKind {
  const t = textOf(p);
  if (/\bbelt\b/.test(t)) return 'belt';
  if (/\bwatch\b/.test(t)) return 'watch';
  if (/\b(bag|tote|backpack|briefcase|weekender|purse|crossbody)\b/.test(t)) return 'bag';
  if (/\b(hat|cap|beanie)\b/.test(t)) return 'hat';
  return 'swatch';
}

export interface ValetTrayItem<T extends LayInput = LayInput> {
  piece: T;
  kind: AccessoryKind;
}

export interface ValetPlan<T extends LayInput = LayInput> {
  outerwear: { piece: T; kind: OuterKind } | null;
  onePiece: { piece: T; kind: OnePieceKind } | null;
  top: { piece: T; kind: TopKind } | null;
  bottom: { piece: T; kind: BottomKind } | null;
  /** Belt threaded through the bottom's waistband loops when a bottom is present. */
  waistBelt: T | null;
  shoes: { piece: T; kind: ShoeKind } | null;
  /** Side tray items (watches, bags, scarves, extra layers, or an unmounted belt). */
  trays: ValetTrayItem<T>[];
  /** Unpicked core slots, used for dashed ghost guides in "Pick your own". */
  missingSlots: ('top' | 'bottom' | 'shoes')[];
}

/**
 * Organizes an outfit onto a folded valet table:
 * outerwear draped behind-left, folded top (or dress) front-center, lengthwise-folded bottom
 * with any belt threaded through its waistband, paired top-down shoes lower-right, and accessories on the right tray.
 */
export function planValet<T extends LayInput>(pieces: T[]): ValetPlan<T> {
  const byCat = (c: Category) => pieces.filter((p) => p.category === c);
  const outers = byCat('outerwear');
  const ones = byCat('one_piece');
  const tops = byCat('top');
  const bottoms = byCat('bottom');
  const shoesList = byCat('shoes');
  const accessories = byCat('accessory');

  const outerwear = outers[0] ? { piece: outers[0], kind: classifyOuter(outers[0]) } : null;
  const onePiece = ones[0] ? { piece: ones[0], kind: classifyOnePiece(ones[0]) } : null;
  const top = !onePiece && tops[0] ? { piece: tops[0], kind: classifyTop(tops[0]) } : null;
  const bottom = !onePiece && bottoms[0] ? { piece: bottoms[0], kind: classifyBottom(bottoms[0]) } : null;
  const shoes = shoesList[0] ? { piece: shoesList[0], kind: classifyShoes(shoesList[0]) } : null;

  let waistBelt: T | null = null;
  const trays: ValetTrayItem<T>[] = [];

  // Extra layered garments (e.g. a second top when a dress/top is already placed) never vanish: show as folded swatches.
  for (const extra of [...outers.slice(1), ...(onePiece ? tops : tops.slice(1)), ...ones.slice(1), ...bottoms.slice(1), ...shoesList.slice(1)]) {
    trays.push({ piece: extra, kind: 'swatch' });
  }

  for (const acc of accessories) {
    const kind = classifyAccessory(acc);
    if (kind === 'belt' && (bottom || onePiece) && !waistBelt) {
      waistBelt = acc;
    } else {
      trays.push({ piece: acc, kind });
    }
  }

  const missingSlots: ('top' | 'bottom' | 'shoes')[] = [];
  if (!top && !onePiece) missingSlots.push('top');
  if (!bottom && !onePiece) missingSlots.push('bottom');
  if (!shoes) missingSlots.push('shoes');

  return { outerwear, onePiece, top, bottom, waistBelt, shoes, trays: trays.slice(0, 4), missingSlots };
}

// ---- Mini-#2: Albers Proportion Totem (viewBox 0 0 100 132) ----

export interface TotemBlock {
  id: number;
  role: 'outer-left' | 'outer-right' | 'torso' | 'belt' | 'leg-left' | 'leg-right' | 'skirt' | 'shoe-left' | 'shoe-right' | 'pip';
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
}

export interface TotemPlan<T extends LayInput = LayInput> {
  blocks: { piece: T; block: TotemBlock }[];
  outerKind: OuterKind | null;
  shoeKind: ShoeKind | null;
  bottomKind: BottomKind | null;
}

/**
 * Computes an Albers vertical proportion totem (viewBox 100 × 132) for compact history & calendar views:
 * outerwear flanks frame the inner top; long coats extend past the waist; shorts stop mid-leg; shoes ground the base.
 */
export function planTotem<T extends LayInput>(pieces: T[]): TotemPlan<T> {
  const v = planValet(pieces);
  const blocks: { piece: T; block: TotemBlock }[] = [];
  const hasOuter = Boolean(v.outerwear);

  if (v.onePiece) {
    const x = hasOuter ? 24 : 16;
    const w = hasOuter ? 52 : 68;
    blocks.push({ piece: v.onePiece.piece, block: { id: v.onePiece.piece.id, role: 'torso', x, y: 8, w, h: 92, rx: 5 } });
  } else if (v.top) {
    const x = hasOuter ? 24 : 14;
    const w = hasOuter ? 52 : 72;
    blocks.push({ piece: v.top.piece, block: { id: v.top.piece.id, role: 'torso', x, y: 8, w, h: 48, rx: 5 } });
  }

  if (v.bottom) {
    const kind = v.bottom.kind;
    if (kind === 'skirt') {
      blocks.push({ piece: v.bottom.piece, block: { id: v.bottom.piece.id, role: 'skirt', x: 16, y: 60, w: 68, h: 38, rx: 4 } });
    } else {
      const h = kind === 'shorts' ? 26 : 44;
      blocks.push({ piece: v.bottom.piece, block: { id: v.bottom.piece.id, role: 'leg-left', x: 18, y: 60, w: 30, h, rx: 4 } });
      blocks.push({ piece: v.bottom.piece, block: { id: v.bottom.piece.id, role: 'leg-right', x: 52, y: 60, w: 30, h, rx: 4 } });
    }
  }

  if (v.waistBelt) {
    blocks.push({ piece: v.waistBelt, block: { id: v.waistBelt.id, role: 'belt', x: 18, y: 55.5, w: 64, h: 4.5, rx: 1.5 } });
  }

  if (v.outerwear) {
    const h = v.outerwear.kind === 'coat' ? 86 : v.outerwear.kind === 'blazer' ? 62 : 54;
    blocks.push({ piece: v.outerwear.piece, block: { id: v.outerwear.piece.id, role: 'outer-left', x: 8, y: 6, w: 18, h, rx: 4 } });
    blocks.push({ piece: v.outerwear.piece, block: { id: v.outerwear.piece.id, role: 'outer-right', x: 74, y: 6, w: 18, h, rx: 4 } });
  }

  if (v.shoes) {
    const isBoots = v.shoes.kind === 'boots';
    const y = isBoots ? 106 : 110;
    const h = isBoots ? 18 : 14;
    blocks.push({ piece: v.shoes.piece, block: { id: v.shoes.piece.id, role: 'shoe-left', x: 18, y, w: 30, h, rx: 5 } });
    blocks.push({ piece: v.shoes.piece, block: { id: v.shoes.piece.id, role: 'shoe-right', x: 52, y, w: 30, h, rx: 5 } });
  }

  v.trays.slice(0, 3).forEach((t, i) => {
    blocks.push({ piece: t.piece, block: { id: t.piece.id, role: 'pip', x: 88, y: 66 + i * 14, w: 8, h: 8, rx: 2.5 } });
  });

  return {
    blocks,
    outerKind: v.outerwear?.kind ?? null,
    shoeKind: v.shoes?.kind ?? null,
    bottomKind: v.bottom?.kind ?? null,
  };
}
