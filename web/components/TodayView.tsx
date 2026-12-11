'use client';
import { useState, useTransition, type CSSProperties } from 'react';
import type { Category } from '@ootd/types.ts';
import { skipToday, undoOutfit, wearOutfit } from '@/lib/actions';
import { BODY_ORDER, byBody, capitalize, CATEGORY_LABEL, lastWornText, type Piece } from '@/lib/piece';
import { Garment } from './Garment';
import { Swatches } from './Swatches';
import { useToast } from './Toast';

interface Props {
  suggestions: { ids: number[]; why: string[] }[];
  pieces: Record<number, Piece>;
  slots: Record<Category, number[]>;
  occasion: string;
  /** Pieces unworn this many days (or never) get their "last worn" line. */
  overdueAfter: number;
}

export function TodayView({ suggestions, pieces, slots, occasion, overdueAfter }: Props) {
  const [index, setIndex] = useState(0);
  const [picking, setPicking] = useState(suggestions.length === 0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const toast = useToast();
  const current = suggestions[index];
  const piecesOf = (ids: number[]) => ids.map((id) => pieces[id]).filter((p): p is Piece => !!p);

  const wear = (ids: number[]) =>
    start(async () => {
      const res = await wearOutfit(ids, occasion);
      if (!res.ok) return toast({ message: res.error });
      window.scrollTo(0, 0); // the page turns into "You're dressed": start reading it from the top
      const outfitId = res.outfitId;
      toast({
        message: 'Logged as today’s outfit.',
        detail: res.warnings?.join(' '),
        ms: res.warnings?.length ? 10_000 : 6000,
        action: {
          label: 'Undo',
          run: () => void undoOutfit(outfitId).then((r) => toast({ message: r.ok ? 'Removed from today.' : r.error })),
        },
      });
    });

  const skip = (p: Piece) =>
    start(async () => {
      const res = await skipToday(p.id);
      toast({ message: res.ok ? `${capitalize(p.name)} is off the list for today.` : res.error });
    });

  const another = () => {
    if (index + 1 < suggestions.length) return setIndex(index + 1);
    setSelected(new Set(current?.ids));
    setPicking(true);
  };

  // One per slot, except accessories, so tapping a second top swaps it in.
  const toggle = (id: number, category: Category) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        if (category !== 'accessory') for (const other of slots[category]) next.delete(other);
        next.add(id);
      }
      return next;
    });

  const hasCandidates = BODY_ORDER.some((c) => slots[c].length > 0);

  if (picking) {
    if (!hasCandidates) return null;
    return (
      <section aria-labelledby="pick-title">
        <h2 id="pick-title" className="title">
          Pick your own
        </h2>
        <p className="lede" style={{ marginTop: '0.5rem' }}>
          Everything that suits today, longest unworn first. Tap to choose.
        </p>
        {BODY_ORDER.filter((c) => slots[c].length > 0).map((c) => (
          <div className="slot" key={c}>
            <h3 className="subhead">{CATEGORY_LABEL[c].many}</h3>
            <ul className="slot-row">
              {piecesOf(slots[c]).map((p) => (
                <li key={p.id}>
                  <button type="button" className="pick" aria-pressed={selected.has(p.id)} onClick={() => toggle(p.id, c)}>
                    <Garment piece={p} />
                    <span className="pick-name">{capitalize(p.name)}</span>
                    <span className="muted small">{lastWornText(p)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="action-bar">
          <button type="button" className="btn btn-ink" disabled={pending || selected.size === 0} onClick={() => wear([...selected])}>
            {pending ? 'Logging…' : selected.size ? `Wore these (${selected.size})` : 'Wore these'}
          </button>
          {suggestions.length > 0 && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPicking(false);
                setIndex(0);
              }}
            >
              Back to picks
            </button>
          )}
        </div>
      </section>
    );
  }

  if (!current) return null;
  const look = piecesOf(current.ids).sort(byBody);
  return (
    <section aria-label="Today’s outfit">
      <ul className="look" key={index}>
        {look.map((p, n) => (
          <li className="look-piece" key={p.id} style={{ '--i': n } as CSSProperties}>
            <Garment piece={p} eager={n < 2} />
            <div className="wall-label">
              <h2>{capitalize(p.name)}</h2>
              <p className="muted small">
                {capitalize(p.subcategory)}
                {p.pattern !== 'solid' && p.pattern !== 'other' ? `, ${p.pattern}` : ''}
              </p>
              {(p.daysSince === null || p.daysSince >= overdueAfter) && <p className="overdue">{lastWornText(p)}</p>}
              <Swatches swatches={p.swatches} measured={p.measured} />
              <button type="button" className="text-btn" disabled={pending} onClick={() => skip(p)}>
                Not this piece
              </button>
            </div>
          </li>
        ))}
      </ul>

      {current.why.length > 0 && (
        <div className="why">
          <h2 className="subhead">Why it works</h2>
          <ul>
            {current.why.map((line) => (
              <li key={line}>{capitalize(line)}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="action-bar">
        <button type="button" className="btn btn-ink" disabled={pending} onClick={() => wear(current.ids)}>
          {pending ? 'Logging…' : 'Wore it'}
        </button>
        <button type="button" className="btn" disabled={pending} onClick={another}>
          {index + 1 < suggestions.length ? 'Another' : 'See all options'}
        </button>
      </div>
    </section>
  );
}
