'use client';
import { useState, useTransition } from 'react';
import { laundryDone } from '@/lib/actions';
import { capitalize, type Piece } from '@/lib/piece';
import { Garment } from './Garment';
import { useToast } from './Toast';

type Row = { piece: Piece; worn: number; limit: number };

/** Pieces due for a wash start checked (a typical load is the whole hamper); worn-but-not-due ones start unchecked. */
export function LaundryForm({ due, worn }: { due: Row[]; worn: Row[] }) {
  const [checked, setChecked] = useState<Set<number>>(() => new Set(due.map((r) => r.piece.id)));
  const [pending, start] = useTransition();
  const toast = useToast();
  const all = [...due, ...worn].map((r) => r.piece.id);
  const everything = checked.size === all.length;

  const toggle = (id: number) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const submit = () =>
    start(async () => {
      const res = await laundryDone([...checked]);
      toast({ message: res.ok ? (res.warnings?.[0] ?? 'Done.') : res.error });
    });

  const group = (title: string, rows: Row[]) =>
    rows.length > 0 && (
      <fieldset className="hamper-group">
        <legend className="subhead">
          {title}
        </legend>
        <ul className="hamper">
          {rows.map(({ piece: p, worn: n, limit }) => (
            <li key={p.id}>
              <label className="hamper-row">
                <input type="checkbox" checked={checked.has(p.id)} onChange={() => toggle(p.id)} />
                <Garment piece={p} />
                <span>
                  <span className="hamper-name">{capitalize(p.name)}</span>
                  <span className="muted small">
                    {n} of {limit} {limit === 1 ? 'wear' : 'wears'}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {group('Due for a wash', due)}
      {group('Worn since the last wash', worn)}
      <div className="action-bar">
        <button type="submit" className="btn btn-ink" disabled={pending || checked.size === 0}>
          {pending ? 'Saving…' : `Laundry done${checked.size ? ` (${checked.size})` : ''}`}
        </button>
        <button type="button" className="btn" onClick={() => setChecked(new Set(everything ? [] : all))}>
          {everything ? 'Select none' : 'Select all'}
        </button>
      </div>
    </form>
  );
}
