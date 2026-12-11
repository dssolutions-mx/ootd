import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CATEGORIES } from '@ootd/types.ts';
import type { Category } from '@ootd/types.ts';
import * as repo from '@ootd/core/repo.ts';
import { Garment } from '@/components/Garment';
import { SearchIcon } from '@/components/icons';
import { SwatchDots } from '@/components/Swatches';
import { plural } from '@/lib/format';
import { capitalize, CATEGORY_LABEL, lastWornText, type Piece } from '@/lib/piece';
import { getDb, getToday, requireAuth, toPiece } from '@/lib/server';

export const metadata: Metadata = { title: 'Closet' };

const STATUSES = ['active', 'retired', 'all'] as const;
type Filters = { q: string; category?: Category; color?: string; status: (typeof STATUSES)[number]; wash: boolean };

/** A /closet URL with `change` applied to the current filters; defaults are left out to keep URLs short. */
function hrefWith(f: Filters, change: Partial<Filters>): string {
  const next = { ...f, ...change };
  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.category) params.set('category', next.category);
  if (next.color) params.set('color', next.color);
  if (next.status !== 'active') params.set('status', next.status);
  if (next.wash) params.set('wash', '1');
  const qs = params.toString();
  return qs ? `/closet?${qs}` : '/closet';
}

export default async function ClosetPage({ searchParams }: PageProps<'/closet'>) {
  await requireAuth();
  const [db, today, sp] = await Promise.all([getDb(), getToday(), searchParams]);
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
  const f: Filters = {
    q: one(sp.q).trim().slice(0, 80),
    category: CATEGORIES.find((c) => c === one(sp.category)),
    color: one(sp.color) || undefined,
    status: STATUSES.find((s) => s === one(sp.status)) ?? 'active',
    wash: one(sp.wash) === '1',
  };

  const items = f.q ? await repo.findItems(db, f.q) : await repo.listItems(db, { status: 'all' });
  const inStatus = items
    .map((i) => toPiece(i, today))
    .filter((p) => f.status === 'all' || p.status === f.status)
    .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category)); // stable: keeps name order within a category

  // Color families present in this view, each shown with a real swatch from the closet.
  const families = new Map<string, string>();
  for (const p of inStatus) for (const s of p.swatches) if (!families.has(s.family)) families.set(s.family, s.hex);

  const shown = inStatus.filter(
    (p) =>
      (!f.category || p.category === f.category) &&
      (!f.color || p.swatches.some((s) => s.family === f.color)) &&
      (!f.wash || p.dirty),
  );
  const dirtyCount = inStatus.filter((p) => p.dirty).length;
  const filtered = Boolean(f.q || f.category || f.color || f.wash || f.status !== 'active');

  return (
    <>
      <div className="page-head">
        <h1 className="title">Closet</h1>
        <p className="muted">{filtered ? `${shown.length} of ${plural(inStatus.length, 'piece')}` : plural(inStatus.length, 'piece')}</p>
      </div>

      <Form action="/closet" role="search" className="search">
        <SearchIcon />
        <label htmlFor="closet-q" className="visually-hidden">
          Search your closet
        </label>
        <input id="closet-q" type="search" name="q" defaultValue={f.q} placeholder="Search by name, color or type" autoComplete="off" />
        {f.category && <input type="hidden" name="category" value={f.category} />}
        {f.color && <input type="hidden" name="color" value={f.color} />}
        {f.status !== 'active' && <input type="hidden" name="status" value={f.status} />}
        {f.wash && <input type="hidden" name="wash" value="1" />}
      </Form>

      <nav className="filters" aria-label="Filter the closet">
        <div className="filter-row">
          <FilterLink href={hrefWith(f, { category: undefined })} on={!f.category}>
            Everything
          </FilterLink>
          {CATEGORIES.map((c) => (
            <FilterLink key={c} href={hrefWith(f, { category: c })} on={f.category === c}>
              {CATEGORY_LABEL[c].many}
            </FilterLink>
          ))}
        </div>
        {families.size > 1 && (
          <div className="filter-row">
            <FilterLink href={hrefWith(f, { color: undefined })} on={!f.color}>
              Any color
            </FilterLink>
            {[...families].map(([family, hex]) => (
              <FilterLink key={family} href={hrefWith(f, { color: family })} on={f.color === family}>
                <span className="chip-dot" style={{ background: hex }} aria-hidden="true" />
                {capitalize(family)}
              </FilterLink>
            ))}
          </div>
        )}
        <div className="filter-row">
          <FilterLink href={hrefWith(f, { wash: !f.wash })} on={f.wash} className="wash">
            Needs wash{dirtyCount ? ` (${dirtyCount})` : ''}
          </FilterLink>
          {STATUSES.map((s) => (
            <FilterLink key={s} href={hrefWith(f, { status: s })} on={f.status === s}>
              {s === 'all' ? 'Active and retired' : capitalize(s)}
            </FilterLink>
          ))}
        </div>
      </nav>

      {shown.length === 0 ? (
        <div className="message">
          <h2 className="subhead">{inStatus.length ? 'Nothing matches these filters.' : 'No pieces here yet.'}</h2>
          <p className="actions">
            {filtered ? (
              <Link href="/closet" className="btn">
                Clear filters
              </Link>
            ) : (
              <Link href="/scan" className="btn btn-ink">
                Scan your clothes
              </Link>
            )}
          </p>
        </div>
      ) : (
        <ul className="grid">
          {shown.map((p, n) => (
            <li key={p.id}>
              <ClosetCard piece={p} eager={n < 4} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function FilterLink({ href, on, className, children }: { href: string; on: boolean; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={`filter${className ? ` ${className}` : ''}`} aria-current={on ? 'true' : undefined} scroll={false} replace>
      {children}
    </Link>
  );
}

function ClosetCard({ piece: p, eager }: { piece: Piece; eager: boolean }) {
  const worn = p.wearCount === 0 ? 'Never worn' : `${plural(p.wearCount, 'wear')}, ${lastWornText(p).toLowerCase()}`;
  return (
    <Link href={`/closet/${p.id}`} className="card">
      <Garment piece={p} eager={eager}>
        {p.status === 'retired' ? <span className="badge retired">Retired</span> : p.dirty && <span className="badge">Needs wash</span>}
      </Garment>
      <h2 className="card-name">{capitalize(p.name)}</h2>
      <p className="card-meta">
        <SwatchDots swatches={p.swatches} />
        <span>{worn}</span>
      </p>
    </Link>
  );
}
