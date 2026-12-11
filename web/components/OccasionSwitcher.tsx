'use client';
import { useRef } from 'react';
import { capitalize } from '@/lib/piece';

export const MOMENT_SHEET_ID = 'moment-sheet';

/** "Add a moment" as a native popover: light-dismiss, Escape and focus return come from the browser. */
export function MomentSheet({ options, onPick }: { options: { occasion: string; hint?: string }[]; onPick: (occasion: string) => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  return (
    <div id={MOMENT_SHEET_ID} popover="auto" ref={sheet} className="sheet" aria-label="Add a moment to today">
      <p className="sheet-title">Add to today</p>
      <ul className="sheet-list">
        {options.map(({ occasion, hint }) => (
          <li key={occasion}>
            <button
              type="button"
              onClick={() => {
                sheet.current?.hidePopover();
                onPick(occasion);
              }}
            >
              {capitalize(occasion)}
              {hint && <span className="hint">{hint}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
