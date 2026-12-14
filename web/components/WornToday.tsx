'use client';
import { useId, useOptimistic, useState, useTransition } from 'react';
import { clearMoment, feelOutfit, likeOutfit } from '@/lib/actions';
import { placeOf } from '@/lib/day';
import { byBody, capitalize, type Piece } from '@/lib/piece';
import { Garment } from './Garment';
import { MiniTotem } from './Lookbook';
import { HeartIcon } from './icons';
import { useToast } from './Toast';
import { attr, focusAfterUpdate } from '@/lib/focus';

type Feel = 'too_cold' | 'just_right' | 'too_warm';

const FEELS: { value: Feel; label: string; toast: string }[] = [
  { value: 'too_cold', label: 'Too cold', toast: 'Noted: I’ll dress you a bit warmer.' },
  { value: 'just_right', label: 'Just right', toast: 'Good. I’ll keep dressing you like this.' },
  { value: 'too_warm', label: 'Too warm', toast: 'Noted: I’ll dress you a bit lighter.' },
];

/** A logged moment, collapsed: what was worn, ❤️, Change (this moment only) and how it felt. */
export function WornMoment({ outfitId, liked, pieces, occasion }: { outfitId: number; liked: boolean; pieces: Piece[]; occasion: string }) {
  const [pending, start] = useTransition();
  const [shownLiked, setShownLiked] = useOptimistic(liked);
  const [felt, setFelt] = useState<Feel | null>(null); // this visit only: comfort is one setting, not stored per outfit
  const toast = useToast();
  const feelId = useId();
  const look = pieces.toSorted(byBody);

  const toggleLike = () =>
    start(async () => {
      setShownLiked(!shownLiked);
      const res = await likeOutfit(outfitId, !shownLiked);
      if (!res.ok) toast({ message: res.error });
      else if (!shownLiked) toast({ message: 'Saved as a favorite. ootd will lean toward outfits like it.' });
    });

  const change = () =>
    start(async () => {
      const res = await clearMoment(occasion);
      toast({ message: res.ok ? `Cleared ${placeOf(occasion)}. Pick again.` : res.error });
      if (res.ok) focusAfterUpdate(`.moment-chip[data-occasion=${attr(occasion)}] a`); // the worn row (and its Change button) is gone
    });

  const report = (f: (typeof FEELS)[number]) =>
    start(async () => {
      if (f.value !== 'just_right') {
        const res = await feelOutfit(f.value);
        if (!res.ok) return toast({ message: res.error });
      }
      setFelt(f.value);
      toast({ message: f.toast });
    });

  return (
    <div className="worn">
      <div className="totem-row">
        <MiniTotem pieces={look} />
        <div className="totem-detail">
          <ul className="mini-look" aria-label="What you wore">
            {look.map((p) => (
              <li key={p.id}>
                <Garment piece={p} />
              </li>
            ))}
          </ul>
          <p className="mini-names">{capitalize(look.map((p) => p.name).join(', '))}</p>
        </div>
      </div>
      <div className="worn-actions">
        <button type="button" className="btn btn-s like-btn" aria-pressed={shownLiked} onClick={toggleLike} disabled={pending}>
          <HeartIcon />
          {shownLiked ? 'Loved' : 'Love it'}
        </button>
        <button type="button" className="text-btn" onClick={change} disabled={pending} aria-label={`Change the outfit for ${placeOf(occasion)}`}>
          Change
        </button>
      </div>
      <div className="feel" role="group" aria-labelledby={feelId}>
        <span id={feelId} className="feel-label">
          How did it feel?
        </span>
        <span className="feel-options">
          {FEELS.map((f) => (
            <button key={f.value} type="button" aria-pressed={felt === f.value} disabled={pending} onClick={() => report(f)}>
              {f.label}
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}
