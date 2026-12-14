'use client';
import Link from 'next/link';
import { Fragment, useId, useState, type CSSProperties } from 'react';
import { MiniTotem, RealPhotos, type TotemPiece } from '../Lookbook';
import s from './insights.module.css';

export type Look = { occasion: string; pieces: TotemPiece[] };
/** null = a day still to come this week. */
export type Day = { date: string; label: string; today: boolean; looks: Look[] } | null;

const WEEKDAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

/** Weeks run left to right, Monday at the top; a filled square is a day with an outfit logged. */
export function WearCalendar({ weeks, months }: { weeks: Day[][]; months: (string | null)[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const captionId = useId();
  const shown = weeks.flat().find((d) => d?.date === open);

  return (
    <div>
      <div className={s.calendar} style={{ '--weeks': weeks.length } as CSSProperties} role="group" aria-label="Outfits logged, by day">
        <div className={s.week}>
          <span />
          {WEEKDAY_LABELS.map((w, n) => (
            <span key={n} className={s.axis} aria-hidden="true">
              {w}
            </span>
          ))}
        </div>
        {weeks.map((week, w) => (
          <div key={w} className={s.week}>
            <span className={s.axis} aria-hidden="true">
              {months[w]}
            </span>
            {week.map((d, n) =>
              !d ? (
                <span key={n} />
              ) : d.looks.length ? (
                <button
                  key={d.date}
                  type="button"
                  className={s.day}
                  data-worn=""
                  data-today={d.today ? '' : undefined}
                  aria-label={`${d.label}: ${d.looks.flatMap((l) => l.pieces.map((p) => p.name)).join(', ')}`}
                  aria-expanded={open === d.date}
                  aria-controls={captionId}
                  onClick={() => setOpen(open === d.date ? null : d.date)}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(d.date)}
                />
              ) : (
                <span key={d.date} className={s.day} data-today={d.today ? '' : undefined} title={`${d.label}: nothing logged`} />
              ),
            )}
          </div>
        ))}
      </div>
      <div id={captionId} className={`chip-caption ${s.caption}`} aria-live="polite">
        {shown ? (
          shown.looks.map((l, n) => (
            <div key={`${l.occasion}-${n}`} className={s.lookRow}>
              <MiniTotem pieces={l.pieces} size="sm" />
              <div className={s.lookDetail}>
              <RealPhotos pieces={l.pieces} compact />
              <p>
                <strong>{shown.label}</strong>, {l.occasion}:{' '}
                {l.pieces.map((p, i) => (
                  <Fragment key={p.id}>
                    <span className={s.piece}>
                      <span className="chip-dot" style={{ background: p.swatches[0]?.hex ?? '#a7a29a' }} aria-hidden="true" />
                      <Link href={`/closet/${p.id}`}>{p.name}</Link>
                    </span>
                    {i < l.pieces.length - 1 && ', '}
                  </Fragment>
                ))}
              </p>
              </div>
            </div>
          ))
        ) : (
          <p>Select a filled day to see what you wore.</p>
        )}
      </div>
    </div>
  );
}
