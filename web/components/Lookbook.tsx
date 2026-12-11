'use client';

import { useEffect, useState } from 'react';
import { isLight } from '@/lib/colors';
import { layOutfit } from '@/lib/lay';
import { capitalize, type Piece } from '@/lib/piece';

const GUIDE_KEY = 'ootd.look-guide';

/** A featureless tailor's figure: shoulders, chest and legs, no face. */
function Figure() {
  return (
    <svg className="lay-figure" viewBox="0 0 200 480" fill="currentColor" aria-hidden="true">
      <path
        d="M88 44h24c2 8 2 14 0 18 28 2 58 14 70 36 6 12 8 28 4 46-4 16-14 26-26 32 6 10 10 24 12 44 4 32 2 78-2 122-2 18-4 40-8 62h-22c2-24 4-52 2-78l-10-48-8 52c-2 28 0 56 2 80h-20c-2-24-2-52-4-80l-8-52-10 48c-2 26 0 54 2 78H62c-4-22-6-44-8-62-4-44-6-90-2-122 2-20 6-34 12-44-12-6-22-16-26-32-4-18-2-34 4-46C30 76 60 64 88 62c-2-4-2-10 0-18z"
      />
    </svg>
  );
}

/**
 * One outfit as a flat lay: real photos (the cutout when we have one), stacked the way a body is built.
 * No color filter. Pieces without a photo are a swatch of their own color.
 */
export function Lookbook({ pieces, live = false, compact = false }: { pieces: Piece[]; live?: boolean; compact?: boolean }) {
  const [guide, setGuide] = useState(true);
  useEffect(() => {
    if (localStorage.getItem(GUIDE_KEY) === '0') setGuide(false);
  }, []);
  const boxes = new Map(layOutfit(pieces).map((b) => [b.id, b]));
  const names = pieces.map((p) => p.name);
  const toggle = () => {
    setGuide((on) => {
      const next = !on;
      localStorage.setItem(GUIDE_KEY, next ? '1' : '0');
      return next;
    });
  };

  return (
    <div className={compact ? 'lookbook lookbook-s' : 'lookbook'} role="group" aria-label={names.length ? `Outfit: ${names.join(', ')}` : 'Outfit, nothing chosen yet'} aria-live={live ? 'polite' : undefined}>
      {guide && <Figure />}
      {pieces.map((p) => {
        const box = boxes.get(p.id);
        if (!box) return null;
        const src = p.cutout ?? p.photo;
        const hex = p.swatches[0]?.hex ?? '#a7a29a';
        return (
          <div
            key={p.id}
            className="lay-item"
            style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`, zIndex: box.z }}
          >
            {src ? (
              <img src={src} alt="" data-cutout={p.cutout ? '' : undefined} />
            ) : (
              <div className="lay-swatch" style={{ background: hex, color: isLight(hex) ? '#1a1917' : '#f5f3ee' }}>
                <span>{capitalize(p.name)}</span>
              </div>
            )}
          </div>
        );
      })}
      {pieces.length === 0 && <p className="lay-empty">Tap pieces to build the outfit.</p>}
      <button type="button" className="lay-guide" aria-pressed={guide} onClick={toggle}>
        Guide
      </button>
    </div>
  );
}
