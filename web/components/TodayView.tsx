'use client';
import { useId, useState, useTransition } from 'react';
import type { Category } from '@ootd/types.ts';
import { skipToday, undoOutfit, wearOutfit } from '@/lib/actions';
import { placeOf, type MomentView } from '@/lib/day';
import { BODY_ORDER, byBody, capitalize, CATEGORY_LABEL, lastWornText, type Piece } from '@/lib/piece';
import { Garment } from './Garment';
import { Lookbook } from './Lookbook';
import { Swatches } from './Swatches';
import { useToast } from './Toast';
import { focusAfterUpdate } from '@/lib/focus';

interface Props {
  suggestions: MomentView['suggestions'];
  pieces: Record<number, Piece>;
  slots: Record<Category, number[]>;
  occasion: string;
  /** The moment this one keeps pieces from, e.g. 'office': kept pieces are marked, new ones say "swap in". */
  carryFrom: string | null;
  /** Pieces unworn this many days (or never) get their "last worn" line. */
  overdueAfter: number;
}

export function TodayView({ suggestions, pieces, slots, occasion, carryFrom, overdueAfter }: Props) {
  const [index, setIndex] = useState(0);
  const [picking, setPicking] = useState(suggestions.length === 0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [focusedId, setFocusedId] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const pickTitle = useId();
  const current = suggestions[index];
  const piecesOf = (ids: number[]) => ids.map((id) => pieces[id]).filter((p): p is Piece => !!p);

  const wear = (ids: number[]) =>
    start(async () => {
      const res = await wearOutfit(ids, occasion);
      if (!res.ok) return toast({ message: res.error });
      window.scrollTo(0, 0); // the strip ticks this moment off and the next one opens: read it from the top
      focusAfterUpdate('.moment-chip[data-state="next"] a'); // the Wore it button is gone; the next moment's chip (or the heading) takes focus
      const outfitId = res.outfitId;
      toast({
        message: `Logged for ${placeOf(occasion)}.`,
        detail: res.warnings?.join(' '),
        ms: res.warnings?.length ? 10_000 : 6000,
        action: {
          label: 'Undo',
          run: () => void undoOutfit(outfitId).then((r) => toast({ message: r.ok ? `Removed from ${placeOf(occasion)}.` : r.error })),
        },
      });
    });

  const skip = (p: Piece) =>
    start(async () => {
      const res = await skipToday(p.id);
      toast({ message: res.ok ? `${capitalize(p.name)} is off the list for today.` : res.error });
    });

  const another = () => {
    setFocusedId(null);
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
      <div role="group" aria-labelledby={pickTitle}>
        <h3 id={pickTitle} className="subhead">
          Pick your own
        </h3>
        <p className="lede" style={{ marginTop: '0.5rem' }}>
          Everything that suits {placeOf(occasion)} today, longest unworn first. Tap to choose.
        </p>
        <Lookbook pieces={piecesOf([...selected]).sort(byBody)} live />
        {BODY_ORDER.filter((c) => slots[c].length > 0).map((c) => (
          <div className="slot" key={c}>
            <h4 className="subhead">{CATEGORY_LABEL[c].many}</h4>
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
      </div>
    );
  }

  if (!current) return null;
  const look = piecesOf(current.ids).sort(byBody);
  const kept = new Set(current.carried);
  const from = kept.size > 0 ? carryFrom : null;
  return (
    <div>
      <div className="look-spread" key={index}>
        <Lookbook pieces={look} focusedId={focusedId} onFocusPiece={setFocusedId} />
        <ul className="piece-notes">
          {look.map((p, n) => (
            <li
              key={p.id}
              data-focused={focusedId === p.id ? '' : undefined}
              onPointerEnter={() => setFocusedId(p.id)}
              onPointerLeave={() => setFocusedId(null)}
            >
              <div className="piece-thumb">
                <Garment piece={p} eager={n < 2} />
              </div>
              <div className="wall-label">
                <h3>
                  <span className="piece-id">#{p.id}</span> {capitalize(p.name)}
                </h3>
                {from && kept.has(p.id) && <p className="carry-mark">From {placeOf(from)}</p>}
                {from && !kept.has(p.id) && p.category !== 'accessory' && <p className="swap-mark">Swap in</p>}
                <p className="muted small">
                  {capitalize(p.subcategory)}
                  {p.pattern !== 'solid' && p.pattern !== 'other' ? `, ${p.pattern}` : ''}
                </p>
                {(p.daysSince === null || p.daysSince >= overdueAfter) && <p className="overdue">{lastWornText(p)}</p>}
                <Swatches swatches={p.swatches} measured={p.measured} />
              </div>
              <button type="button" className="text-btn" disabled={pending} onClick={() => skip(p)}>
                Not this piece
              </button>
            </li>
          ))}
        </ul>
      </div>

      {current.why.length > 0 && (
        <div className="why">
          <h3 className="subhead">Why it works</h3>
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
    </div>
  );
}
