import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import * as repo from '@ootd/core/repo.ts';
import { Garment } from '@/components/Garment';
import { ChevronLeft } from '@/components/icons';
import { ItemActions } from '@/components/ItemActions';
import { formatDay, plural } from '@/lib/format';
import { capitalize, CATEGORY_LABEL, lastWornText } from '@/lib/piece';
import { todayIn } from '@ootd/core/rules.ts';
import { getDb, getSettings, getToday, requireAuth, toPiece } from '@/lib/server';

const loadItem = cache(async (raw: string) => (/^\d{1,9}$/.test(raw) ? repo.getItem(await getDb(), Number(raw)) : null));

export async function generateMetadata({ params }: PageProps<'/closet/[id]'>): Promise<Metadata> {
  await requireAuth();
  const item = await loadItem((await params).id);
  return { title: item ? capitalize(item.name) : 'Not found' };
}

export default async function ItemPage({ params }: PageProps<'/closet/[id]'>) {
  await requireAuth();
  const item = await loadItem((await params).id);
  if (!item) notFound();
  const [today, settings, wears] = await Promise.all([getToday(), getSettings(), repo.recentWears(await getDb(), item.id, 12)]);
  const p = toPiece(item, today);
  const name = capitalize(item.name);

  return (
    <>
      <Link href="/closet" className="back">
        <ChevronLeft />
        Closet
      </Link>
      <article className="item">
        <figure className="item-media">
          <Garment piece={p} alt={item.photo_pathname ? `Photo of the ${item.name}` : `Color tile for the ${item.name}`} eager>
            {p.status === 'retired' ? <span className="badge retired">Retired</span> : p.dirty && <span className="badge">Needs wash</span>}
          </Garment>
        </figure>

        <div className="item-info">
          <header>
            <h1 className="title">{name}</h1>
            <p className="lede" style={{ marginTop: '0.75rem' }}>
              {item.wear_count === 0 ? 'Never worn yet.' : `${lastWornText(p)}, ${plural(item.wear_count, 'wear')} in all.`}
            </p>
          </header>

          <section aria-labelledby="palette-title">
            <h2 id="palette-title" className="subhead">
              Palette
            </h2>
            <ul className="palette">
              {p.swatches.map((s, n) => (
                <li key={`${s.hex}-${n}`}>
                  <span className="patch" style={{ background: s.hex }} aria-hidden="true" />
                  <span>{capitalize(s.name)}</span>
                  <span className="hex">{p.measured ? `${s.hex.toUpperCase()}, ${Math.round(s.share * 100)}%` : ''}</span>
                </li>
              ))}
            </ul>
            {!p.measured && <p className="muted small">Estimated from the color names. A photo measures the real palette.</p>}
          </section>

          <section aria-labelledby="details-title">
            <h2 id="details-title" className="subhead">
              Details
            </h2>
            <dl className="facts">
              <dt>Category</dt>
              <dd>{CATEGORY_LABEL[item.category].one}</dd>
              <dt>Type</dt>
              <dd>{capitalize(item.subcategory)}</dd>
              <dt>Colors</dt>
              <dd>{item.colors.map(capitalize).join(', ') || 'None'}</dd>
              <dt>Pattern</dt>
              <dd>{capitalize(item.pattern)}</dd>
              <dt>Formality</dt>
              <dd>
                <Scale value={item.formality} /> {item.formality} of 5
              </dd>
              <dt>Warmth</dt>
              <dd>
                <Scale value={item.warmth} /> {item.warmth} of 5
              </dd>
              <dt>Seasons</dt>
              <dd>{item.seasons.length ? item.seasons.map(capitalize).join(', ') : 'All year'}</dd>
              <dt>Washing</dt>
              <dd>
                {item.wears_before_wash === null
                  ? 'Never needs a wash'
                  : `${item.wears_since_wash} of ${plural(item.wears_before_wash, 'wear')} since the last wash`}
              </dd>
              <dt>Status</dt>
              <dd>{item.status === 'active' ? 'In rotation' : 'Retired'}</dd>
              <dt>Added</dt>
              <dd>{formatDay(todayIn(settings.city?.timezone, new Date(item.created_at)), { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
              {item.notes && (
                <>
                  <dt>Notes</dt>
                  <dd>{item.notes}</dd>
                </>
              )}
            </dl>
          </section>

          <section aria-labelledby="history-title">
            <h2 id="history-title" className="subhead">
              Recently worn
            </h2>
            {wears.length ? (
              <ul className="history">
                {wears.map((d, n) => (
                  <li key={`${d}-${n}`}>
                    <time dateTime={d}>{formatDay(d, { weekday: 'short', day: 'numeric', month: 'short' })}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Not worn yet. It’ll show up in your suggestions soon.</p>
            )}
          </section>

          <ItemActions id={item.id} retired={item.status === 'retired'} canDelete={item.wear_count === 0} canWash={item.wears_since_wash > 0} />
        </div>
      </article>
    </>
  );
}

function Scale({ value }: { value: number }) {
  return (
    <span className="scale" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} className={n <= value ? 'on' : undefined} />
      ))}
    </span>
  );
}
