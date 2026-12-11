import type { Metadata } from 'next';
import Link from 'next/link';
import * as repo from '@ootd/core/repo.ts';
import { LaundryForm } from '@/components/LaundryForm';
import { plural } from '@/lib/format';
import { getDb, getToday, requireAuth, toPiece } from '@/lib/server';

export const metadata: Metadata = { title: 'Laundry' };

export default async function LaundryPage() {
  await requireAuth();
  const [db, today] = await Promise.all([getDb(), getToday()]);
  // Pieces with no wash limit (shoes, belts) never go in the hamper.
  const items = (await repo.listItems(db, { status: 'active' })).filter((i) => i.wears_before_wash !== null && i.wears_since_wash > 0);
  const rows = items.map((i) => ({ piece: toPiece(i, today), worn: i.wears_since_wash, limit: i.wears_before_wash! }));
  const due = rows.filter((r) => r.piece.dirty);
  const worn = rows.filter((r) => !r.piece.dirty);

  return (
    <>
      <div className="page-head">
        <h1 className="title">Laundry</h1>
      </div>
      {rows.length === 0 ? (
        <div className="message">
          <h2 className="subhead">Nothing waiting for the wash.</h2>
          <p className="lede">Every piece is clean and in rotation.</p>
          <p className="actions">
            <Link href="/" className="btn">
              Back to today
            </Link>
          </p>
        </div>
      ) : (
        <>
          <p className="lede" style={{ marginBottom: '2rem' }}>
            {due.length
              ? `${plural(due.length, 'piece has', 'pieces have')} reached the wash limit and ${due.length === 1 ? 'is' : 'are'} left out of your outfits until you mark ${due.length === 1 ? 'it' : 'them'} clean.`
              : 'Nothing has reached its wash limit yet. Washed something early? Mark it here.'}
          </p>
          <LaundryForm key={rows.map((r) => r.piece.id).join('-')} due={due} worn={worn} />
        </>
      )}
    </>
  );
}
