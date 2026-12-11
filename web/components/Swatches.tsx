'use client';
import { useId, useState } from 'react';
import type { Swatch } from '@ootd/types.ts';

/** Tappable color chips: tap one to read its name and hex. Estimated palettes say so instead of showing a hex. */
export function Swatches({ swatches, measured }: { swatches: Swatch[]; measured: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const captionId = useId();
  const shown = open === null ? null : swatches[open];
  return (
    <div className="chips">
      {swatches.slice(0, 6).map((s, n) => (
        <button
          key={`${s.hex}-${n}`}
          type="button"
          className="chip-btn"
          aria-expanded={open === n}
          aria-controls={captionId}
          aria-label={`${s.name}${measured ? `, ${s.hex}` : ''}`}
          onClick={() => setOpen(open === n ? null : n)}
        >
          <span className="chip-dot" style={{ background: s.hex }} />
        </button>
      ))}
      <p id={captionId} className="chip-caption" aria-live="polite">
        {shown &&
          (measured ? (
            <>
              <strong>{shown.name}</strong> {shown.hex.toUpperCase()}, {Math.round(shown.share * 100)}%
            </>
          ) : (
            <>
              <strong>{shown.name}</strong>, estimated until it has a photo
            </>
          ))}
      </p>
    </div>
  );
}

/** Non-interactive dots, for places where the whole card is a link. */
export function SwatchDots({ swatches }: { swatches: Swatch[] }) {
  return (
    <span className="chips chips-static" aria-hidden="true">
      {swatches.slice(0, 5).map((s, n) => (
        <span key={`${s.hex}-${n}`} className="chip-dot" style={{ background: s.hex }} title={s.name} />
      ))}
    </span>
  );
}
