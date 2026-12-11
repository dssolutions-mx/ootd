'use client';
import Link from 'next/link';
import { useId, useState } from 'react';
import { plural } from '@/lib/format';
import { capitalize } from '@/lib/piece';
import s from './insights.module.css';
import { OUTER, RIM, SIZE, type Dot } from './wheel';

/** Each dot is one color name in the closet, sized by how many pieces wear it; select one to see which. */
export function ColorWheel({ dots, core }: { dots: Dot[]; core: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const captionId = useId();
  const shown = dots.find((d) => d.name === open);
  const c = SIZE / 2;

  return (
    <div className={s.wheel}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label="Color wheel of your closet">
        <circle className={s.guide} cx={c} cy={c} r={OUTER} />
        <circle className={s.guide} cx={c} cy={c} r={core} />
        {RIM.map((l) => (
          <text key={l.label} x={l.x} y={l.y} textAnchor={l.anchor} dominantBaseline="middle" className={s.rim} aria-hidden="true">
            {l.label}
          </text>
        ))}
        {dots.map((d) => (
          <g
            key={d.name}
            role="button"
            tabIndex={0}
            className={s.dot}
            aria-label={`${capitalize(d.name)}, ${plural(d.count, 'piece')}`}
            aria-expanded={open === d.name}
            aria-controls={captionId}
            onClick={() => setOpen(open === d.name ? null : d.name)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(d.name)}
            onFocus={() => setOpen(d.name)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              setOpen(open === d.name ? null : d.name);
            }}
          >
            <circle cx={d.x} cy={d.y} r={Math.max(d.r + 4, 12)} fill="transparent" />
            <circle className={s.sel} cx={d.x} cy={d.y} r={d.r + 4} />
            <circle className={s.ring} cx={d.x} cy={d.y} r={d.r + 2} />
            <circle cx={d.x} cy={d.y} r={d.r} fill={d.hex} className={s.mark} />
          </g>
        ))}
      </svg>
      <p id={captionId} className={`chip-caption ${s.caption}`} aria-live="polite">
        {shown ? (
          <>
            <strong>{capitalize(shown.name)}</strong>, {shown.count === 1 ? '' : `${shown.count} pieces: `}
            {shown.pieces.map((p, n) => (
              <span key={p.id}>
                {n > 0 && ', '}
                <Link href={`/closet/${p.id}`}>{p.name}</Link>
              </span>
            ))}
          </>
        ) : (
          'Select a color to see which pieces wear it.'
        )}
      </p>
    </div>
  );
}
