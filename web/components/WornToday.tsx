'use client';
import { useOptimistic, useTransition, type CSSProperties } from 'react';
import { likeOutfit, undoOutfit } from '@/lib/actions';
import { byBody, capitalize, type Piece } from '@/lib/piece';
import { Garment } from './Garment';
import { HeartIcon } from './icons';
import { Swatches } from './Swatches';
import { useToast } from './Toast';

export function WornToday({ outfitId, liked, pieces }: { outfitId: number; liked: boolean; pieces: Piece[] }) {
  const [pending, start] = useTransition();
  const [shownLiked, setShownLiked] = useOptimistic(liked);
  const toast = useToast();

  const toggleLike = () =>
    start(async () => {
      setShownLiked(!shownLiked);
      const res = await likeOutfit(outfitId, !shownLiked);
      if (!res.ok) toast({ message: res.error });
      else if (!shownLiked) toast({ message: 'Saved as a favorite.' });
    });

  const change = () =>
    start(async () => {
      const res = await undoOutfit(outfitId);
      toast({ message: res.ok ? 'Today’s log is cleared. Pick again.' : res.error });
    });

  return (
    <section aria-label="What you wore today">
      <ul className="look">
        {pieces.toSorted(byBody).map((p, n) => (
          <li className="look-piece" key={p.id} style={{ '--i': n } as CSSProperties}>
            <Garment piece={p} eager={n < 2} />
            <div className="wall-label">
              <h2>{capitalize(p.name)}</h2>
              <p className="muted small">{capitalize(p.subcategory)}</p>
              <Swatches swatches={p.swatches} measured={p.measured} />
            </div>
          </li>
        ))}
      </ul>
      <div className="action-bar">
        <button type="button" className="btn btn-ink like-btn" aria-pressed={shownLiked} onClick={toggleLike} disabled={pending}>
          <HeartIcon />
          {shownLiked ? 'Loved' : 'Love it'}
        </button>
        <button type="button" className="btn" onClick={change} disabled={pending}>
          Change outfit
        </button>
      </div>
    </section>
  );
}
