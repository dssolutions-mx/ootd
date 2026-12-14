'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, useTransition, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Category } from '@ootd/types.ts';
import { addMoment, removeMoment, resetMoments, setMoments } from '@/lib/actions';
import { overrideActive } from '@ootd/core/override.ts';
import { momentStates, placeOf, type MomentState, type MomentView } from '@/lib/day';
import { plural } from '@/lib/format';
import { byBody, capitalize, type Piece } from '@/lib/piece';
import { Garment } from './Garment';
import { MiniTotem } from './Lookbook';
import { CheckIcon, ChevronDown, CloseIcon, PlusIcon } from './icons';
import { MOMENT_SHEET_ID, MomentSheet } from './OccasionSwitcher';
import { MomentTune } from './MomentTune';
import { TodayView } from './TodayView';
import { useToast } from './Toast';
import { WornMoment } from './WornToday';

interface Props {
  moments: MomentView[];
  /** Today's planned moments (what add, remove and reset change; their undo puts this list back). */
  occasions: string[];
  pieces: Record<number, Piece>;
  overdueAfter: number;
  /** False for a one-moment view (?occasion=): the strip only jumps. */
  editable: boolean;
  /** The day differs from the routine: offer the way back. */
  custom: boolean;
  /** e.g. "Thursday". */
  weekday: string;
  /** Occasions that can be added, with a hint ("Evening"). */
  options: { occasion: string; hint?: string }[];
  maxMoments: number;
  /** Evening temperature (°C) for evening moments, when there's weather. */
  evening: number | null;
}

const sectionId = (n: number) => `moment-${n}`;

function overrideLine(m: MomentView): string | null {
  if (!overrideActive(m.override)) return null;
  const bits: string[] = [];
  if (m.override.formality_min != null || m.override.formality_max != null) bits.push(`formality ${m.formality.min}–${m.formality.max}`);
  if (m.override.temp_c != null) bits.push(`${m.override.temp_c}°`);
  if (m.override.rain != null) bits.push(`${m.override.rain}% rain`);
  if (m.override.mood) bits.push(`${m.override.mood} colors`);
  return `Set for today: ${bits.join(', ')}.`;
}
const STATE_TEXT: Record<MomentState, string> = { logged: 'worn', next: 'next', later: 'later' };

/**
 * The day, moment by moment. One unlogged moment is open at a time (the next one, unless the owner opens
 * another), so there's only ever one floating action bar; the rest are previews or worn rows.
 */
export function DayView({ moments, occasions, pieces, overdueAfter, editable, custom, weekday, options, maxMoments, evening }: Props) {
  const states = momentStates(moments);
  const next = moments[states.indexOf('next')]?.occasion ?? null;
  const [chosen, setChosen] = useState<string | null>(null);
  // A chosen moment that got logged (or removed) falls back to the next one.
  const open = chosen && moments.some((m) => m.occasion === chosen && !m.worn) ? chosen : next;
  const [pending, start] = useTransition();
  const toast = useToast();
  const strip = useRef<HTMLElement>(null);
  const refocus = useRef(false);
  const dayKey = occasions.join();

  // A removed chip takes its focused × with it: once the new day arrives, focus goes to the strip's Add.
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (strip.current?.querySelector<HTMLElement>('[popovertarget]') ?? strip.current?.querySelector('a'))?.focus();
  }, [dayKey]);

  /** Opens a moment and brings it to the top: the one above collapsing must not leave the reader somewhere else. */
  const openMoment = (n: number) => {
    flushSync(() => setChosen(moments[n]!.occasion));
    const section = document.getElementById(sectionId(n));
    section?.querySelector<HTMLElement>('.moment-title')?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const jump = (e: MouseEvent, n: number) => {
    if (moments[n]!.worn) return; // a plain anchor jump to the worn row
    e.preventDefault();
    openMoment(n);
  };

  const undoTo = (before: string[]) => ({
    label: 'Undo',
    run: () => void setMoments(before).then((r) => !r.ok && toast({ message: r.error })),
  });

  const add = (occasion: string) =>
    start(async () => {
      const res = await addMoment(occasion);
      toast(res.ok ? { message: `${capitalize(occasion)} added to today.`, action: undoTo(occasions) } : { message: res.error });
    });

  const remove = (occasion: string) =>
    start(async () => {
      refocus.current = true;
      const res = await removeMoment(occasion);
      if (!res.ok) refocus.current = false; // nothing was removed: don't steal focus on the next change
      toast(res.ok ? { message: `${capitalize(occasion)} is off today.`, action: undoTo(occasions) } : { message: res.error });
    });

  const reset = () =>
    start(async () => {
      const res = await resetMoments();
      toast(res.ok ? { message: `Back to your usual ${weekday}.`, action: undoTo(occasions) } : { message: res.error });
    });

  const canRemove = editable && occasions.length > 1;
  const addable = options.filter((o) => !occasions.includes(o.occasion));

  return (
    <>
      <nav ref={strip} className="day-strip" aria-label="Today’s moments">
        <ol className="moment-chips">
          {moments.map((m, n) => (
            <li key={m.occasion} className="moment-chip" data-state={states[n]} data-occasion={m.occasion}>
              <a href={`#${sectionId(n)}`} onClick={(e) => jump(e, n)} aria-current={states[n] === 'next' ? 'step' : undefined}>
                {states[n] === 'logged' && <CheckIcon />}
                {capitalize(m.occasion)}
                <span className="visually-hidden">, {STATE_TEXT[states[n]!]}</span>
              </a>
              {canRemove && !m.worn && occasions.includes(m.occasion) && (
                <button type="button" className="chip-x" aria-label={`Remove ${m.occasion} from today`} disabled={pending} onClick={() => remove(m.occasion)}>
                  <CloseIcon />
                </button>
              )}
            </li>
          ))}
          {editable && occasions.length < maxMoments && addable.length > 0 && (
            <li className="moment-chip" data-state="add">
              <button type="button" popoverTarget={MOMENT_SHEET_ID} disabled={pending}>
                <PlusIcon width={16} height={16} />
                Add
              </button>
            </li>
          )}
        </ol>
        {editable && custom && (
          <button type="button" className="text-btn" onClick={reset} disabled={pending}>
            Back to your usual {weekday}
          </button>
        )}
      </nav>
      {editable && <MomentSheet options={addable} onPick={add} />}

      {moments.map((m, n) => (
        <section key={m.occasion} id={sectionId(n)} className="moment" data-state={states[n]} aria-labelledby={`${sectionId(n)}-title`}>
          <div className="moment-head">
            <h2 id={`${sectionId(n)}-title`} className="moment-title" tabIndex={-1}>
              {capitalize(placeOf(m.occasion))}
            </h2>
            {m.worn && (
              <span className="moment-done">
                <CheckIcon />
                Worn
              </span>
            )}
            {m.active && <span className="tag">Sportswear</span>}
            {m.evening && (
              <span className="tag">
                {m.override.temp_c != null ? `Evening, ${m.override.temp_c}°` : evening === null ? 'Evening' : `Evening, about ${evening}°`}
              </span>
            )}
          </div>
          {m.worn ? (
            <>
              {overrideLine(m) && <p className="tune-note">{overrideLine(m)}</p>}
            <WornMoment
              outfitId={m.worn.id}
              liked={m.worn.liked}
              occasion={m.occasion}
              pieces={m.worn.ids.map((id) => pieces[id]).filter((p): p is Piece => !!p)}
            />
            </>
          ) : m.occasion === open ? (
            <>
              <MomentTune
                occasion={m.occasion}
                formality={m.formality}
                baseFormality={m.baseFormality}
                override={m.override}
                forecastTemp={m.forecastTemp}
                forecastRain={m.forecastRain}
              />
              {m.suggestions.length === 0 && <Shortfall slots={m.slots} dirty={m.dirty} occasion={m.occasion} />}
              <TodayView
                key={m.suggestions.map((s) => s.ids.join('-')).join('|') || 'none'}
                suggestions={m.suggestions}
                pieces={pieces}
                slots={m.slots}
                occasion={m.occasion}
                carryFrom={m.carryFrom}
                overdueAfter={overdueAfter}
              />
            </>
          ) : (
            <Preview moment={m} pieces={pieces} onOpen={() => openMoment(n)} />
          )}
        </section>
      ))}
    </>
  );
}

/** A later moment, compact: its first suggestion as small tiles and names. Tapping opens it in full. */
function Preview({ moment: m, pieces, onOpen }: { moment: MomentView; pieces: Record<number, Piece>; onOpen: () => void }) {
  const top = m.suggestions[0];
  const look = (top?.ids ?? []).map((id) => pieces[id]).filter((p): p is Piece => !!p).sort(byBody);
  return (
    <button type="button" className="preview" onClick={onOpen}>
      {top ? (
        <>
          <span className="totem-row" aria-hidden="true">
            <MiniTotem pieces={look} />
            <span className="totem-detail">
              <span className="mini-look">
                {look.map((p) => (
                  <span key={p.id}>
                    <Garment piece={p} />
                  </span>
                ))}
              </span>
              <span className="mini-names">{capitalize(look.map((p) => p.name).join(', '))}</span>
            </span>
          </span>
          {top.why[0] && <span className="preview-why">{capitalize(top.why[0])}.</span>}
        </>
      ) : (
        <span className="mini-names">No complete outfit fits yet.</span>
      )}
      <span className="preview-more">
        {top ? 'See the outfit' : 'See what fits'}
        <span className="visually-hidden"> for {placeOf(m.occasion)}</span>
        <ChevronDown />
      </span>
    </button>
  );
}

/** Says which part of an outfit is missing for this moment and the likely fix. */
function Shortfall({ slots, dirty, occasion }: { slots: Record<Category, number[]>; dirty: number; occasion: string }) {
  const gaps: string[] = [];
  if (!slots.one_piece.length && !slots.top.length) gaps.push('tops');
  if (!slots.one_piece.length && !slots.bottom.length) gaps.push('bottoms');
  if (!slots.shoes.length) gaps.push('shoes');
  const place = placeOf(occasion);
  return (
    <div className="message">
      <h3 className="subhead">{gaps.length ? `No ${gaps.join(' or ')} fit ${place} today.` : `No complete outfit fits ${place} today.`}</h3>
      {dirty > 0 ? (
        <p className="lede">
          {plural(dirty, 'piece is', 'pieces are')} waiting for the wash. Mark them clean and they’re back in rotation.
        </p>
      ) : (
        <p className="lede">Nothing clean matches {place} in this weather. Try another moment, or add more pieces.</p>
      )}
      <div className="actions">
        {dirty > 0 && (
          <Link href="/laundry" className="btn btn-ink">
            Go to laundry
          </Link>
        )}
        <Link href="/scan" className="btn">
          Add pieces
        </Link>
      </div>
    </div>
  );
}
