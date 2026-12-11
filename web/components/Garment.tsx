import type { CSSProperties, ReactNode } from 'react';
import type { Category, Pattern, Swatch } from '@ootd/types.ts';
import { isLight } from '@/lib/colors';
import type { Piece } from '@/lib/piece';

/** The garment's photo, or a fabric-sample tile drawn from its colors when there is no photo. */
export function Garment({ piece, alt = '', eager = false, children }: { piece: Piece; alt?: string; eager?: boolean; children?: ReactNode }) {
  return (
    <div className="garment">
      {piece.photo ? (
        <img src={piece.photo} alt={alt} width={800} height={1000} loading={eager ? 'eager' : 'lazy'} decoding="async" />
      ) : (
        <SwatchTile swatches={piece.swatches} pattern={piece.pattern} category={piece.category} label={alt} />
      )}
      {children}
    </div>
  );
}

function SwatchTile({ swatches, pattern, category, label }: { swatches: Swatch[]; pattern: Pattern; category: Category; label: string }) {
  const main = swatches[0]?.hex ?? '#a7a29a';
  const style: CSSProperties = { background: fabric(swatches, pattern) };
  const stroke = isLight(main) ? 'rgb(26 25 23 / 0.3)' : 'rgb(255 255 255 / 0.42)';
  return (
    <div className="swatch-tile" style={style} role={label ? 'img' : undefined} aria-label={label || undefined}>
      <svg viewBox="0 0 48 48" stroke={stroke} aria-hidden="true">
        <path d={GLYPHS[category]} />
      </svg>
    </div>
  );
}

const mix = (hex: string, pct: number) => `color-mix(in srgb, ${hex} ${pct}%, transparent)`;

/** CSS background imitating the weave: bands for solids, stripes, gingham, a dotted print, a fine twill. */
function fabric(swatches: Swatch[], pattern: Pattern): string {
  const [first, second] = swatches;
  const c0 = first?.hex ?? '#a7a29a';
  // A one-color pattern still needs a contrasting thread.
  const c1 = second?.hex ?? (isLight(c0) ? '#1a1917' : '#ffffff');
  switch (pattern) {
    case 'stripe':
      return `repeating-linear-gradient(90deg, ${c0} 0 13px, ${mix(c1, second ? 100 : 30)} 13px 19px), ${c0}`;
    case 'check':
      return `repeating-linear-gradient(0deg, ${mix(c1, 45)} 0 11px, transparent 11px 22px), repeating-linear-gradient(90deg, ${mix(c1, 45)} 0 11px, transparent 11px 22px), ${c0}`;
    case 'print':
      return `radial-gradient(circle, ${c1} 0 2.5px, transparent 3px) 0 0 / 18px 18px, radial-gradient(circle, ${mix(c1, 70)} 0 2px, transparent 2.5px) 9px 9px / 18px 18px, ${c0}`;
    case 'texture':
      return `repeating-linear-gradient(45deg, ${mix(c1, 12)} 0 1px, transparent 1px 4px), repeating-linear-gradient(-45deg, ${mix(c1, 8)} 0 1px, transparent 1px 5px), ${c0}`;
    default: {
      if (swatches.length < 2) return c0;
      // Horizontal bands sized by each color's share, main color on top: a color card.
      let at = 0;
      const total = swatches.reduce((s, x) => s + x.share, 0) || 1;
      const stops = swatches.map((s) => {
        const from = at;
        at += (s.share / total) * 100;
        return `${s.hex} ${from.toFixed(1)}% ${at.toFixed(1)}%`;
      });
      return `linear-gradient(180deg, ${stops.join(', ')})`;
    }
  }
}

// Line drawings on a 48 grid, one per category, so a color tile still reads as a garment.
const GLYPHS: Record<Category, string> = {
  top: 'M17 8 9 12l3 7 3-1v22h18V18l3 1 3-7-8-4c-1 3-4 5-7 5s-6-2-7-5Z',
  bottom: 'M15 7h18l2 34h-8l-3-23-3 23h-8l2-34Z',
  one_piece: 'M19 7h10l-1 7 7 27H13l7-27-1-7Z',
  outerwear: 'M18 7 10 11 8 34l5 1v6h22v-6l5-1-2-23-8-4-6 8-6-8Zm6 8v26',
  shoes: 'M8 31v-9l10-1c3 4 8 6 16 7 4 .5 6 2 6 5v2H8v-4Z',
  accessory: 'M14 20h20l2 20H12l2-20Zm5 0v-3a5 5 0 0 1 10 0v3',
};
