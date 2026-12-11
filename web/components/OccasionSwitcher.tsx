'use client';
import Link from 'next/link';
import { useRef } from 'react';
import { capitalize } from '@/lib/piece';
import { ChevronDown } from './icons';

const SHEET_ID = 'occasion-sheet';

/** The occasion word inside the Today headline; tapping it opens the occasion sheet. */
export function OccasionTrigger({ current }: { current: string }) {
  return (
    <button type="button" className="occasion-trigger" popoverTarget={SHEET_ID} aria-label={`${current}, change occasion`}>
      {current}
      <ChevronDown />
    </button>
  );
}

/** A native popover: light-dismiss, Escape and focus return come from the browser. */
export function OccasionSheet({ current, options, usual, weekday }: { current: string; options: string[]; usual?: string; weekday: string }) {
  const sheet = useRef<HTMLDivElement>(null);
  return (
    <div id={SHEET_ID} popover="auto" ref={sheet} className="sheet" aria-label="Choose an occasion">
      <p className="sheet-title">Dress for</p>
      <ul className="sheet-list">
        {options.map((o) => (
          <li key={o}>
            <Link
              href={o === usual ? '/' : `/?occasion=${encodeURIComponent(o)}`}
              aria-current={o === current ? 'true' : undefined}
              onClick={() => sheet.current?.hidePopover()}
              scroll={false}
            >
              {capitalize(o)}
              {o === usual && <span className="hint">Your usual {weekday}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
