import type { Metadata } from 'next';
import Link from 'next/link';
import type { Category } from '@ootd/types.ts';
import { WEEKDAYS } from '@ootd/types.ts';
import * as repo from '@ootd/core/repo.ts';
import { explainPreferences } from '@ootd/core/learn.ts';
import { countDecisions, loadPreferences } from '@ootd/core/learn-store.ts';
import { addDays, buildReport, weekdayOf } from '@ootd/core/rules.ts';
import type { Preferences } from '@ootd/types.ts';
import { Garment } from '@/components/Garment';
import { ColorWheel } from '@/components/insights/ColorWheel';
import s from '@/components/insights/insights.module.css';
import { WearCalendar, type Day } from '@/components/insights/WearCalendar';
import { layoutWheel } from '@/components/insights/wheel';
import { closetColors, isLight } from '@/lib/colors';
import { comfortSentence } from '@/lib/day';
import { formatDay, plural } from '@/lib/format';
import { BODY_ORDER, capitalize, CATEGORY_LABEL, lastWornText, type Piece } from '@/lib/piece';
import { getDb, getSettings, getToday, requireAuth, toPiece } from '@/lib/server';

export const metadata: Metadata = { title: 'Insights' };

const WEEKS = 12;
const TASTE_MIN_SIGNALS = 10; // explainPreferences says nothing before this many signals

export default async function InsightsPage() {
  await requireAuth();
  const [db, settings, today] = await Promise.all([getDb(), getSettings(), getToday()]);
  const [items, outfits, prefs, decisions] = await Promise.all([
    repo.listItems(db, { status: 'all' }),
    repo.listOutfits(db, { until: today }), // full history: "never worn" must mean never
    loadPreferences(db),
    countDecisions(db),
  ]);
  const pieces = new Map(items.map((i) => [i.id, toPiece(i, today)]));
  const active = [...pieces.values()].filter((p) => p.status === 'active');
  if (active.length === 0) return <EmptyCloset />;

  const report = buildReport(items, outfits, today, settings);
  const { totals, window_days: windowDays } = report;
  const logged = outfits.length > 0;
  const piecesOf = (ids: { id: number }[]) => ids.map((x) => pieces.get(x.id)).filter((p): p is Piece => !!p);

  return (
    <div className={s.page}>
      <header className={s.head}>
        <h1 className="display">
          {!logged
            ? 'Nothing logged yet.'
            : totals.worn_in_window === 0
              ? `No outfits logged in the last ${windowDays} days.`
              : `You wore ${Math.round((100 * totals.worn_in_window) / totals.active)}% of your closet in the last ${windowDays} days.`}
        </h1>
        <p className="lede">
          {logged ? (
            <RotationLine totals={totals} />
          ) : (
            <>
              Tap <Link href="/">Wore it</Link> on Today each morning. This page fills in with how much of your closet you rotate, what
              you reach for, and what’s waiting for a turn.
            </>
          )}
        </p>
        {logged && (
          <div className={s.rail} aria-hidden="true">
            <span style={{ width: `${(100 * totals.worn_in_window) / totals.active}%` }} />
          </div>
        )}
      </header>

      <div className={s.sections}>
        <Taste prefs={prefs} decisions={decisions} />
        {logged && <CalendarSection today={today} outfits={outfits} pieces={pieces} />}
        {logged && <MostWorn rows={report.most_worn.map((r) => ({ piece: pieces.get(r.id)!, wears: r.wears }))} />}
        {logged && <Forgotten pieces={piecesOf(report.unworn_in_window)} windowDays={windowDays} never={totals.never_worn} />}
        <Colors pieces={active} />
        <Categories pieces={active} />
      </div>
    </div>
  );
}

/** What the learned model says about the owner, in plain sentences, and how sure it is. */
function Taste({ prefs, decisions }: { prefs: Preferences; decisions: number }) {
  // Comfort is written here with its number, so the core's own comfort line is left out.
  const statements = explainPreferences({ ...prefs, comfort_offset_c: 0 });
  const comfort = comfortSentence(prefs.comfort_offset_c);
  const early = prefs.signals < TASTE_MIN_SIGNALS;
  return (
    <section className={s.section} aria-labelledby="taste-title">
      <h2 id="taste-title" className="subhead">
        Your taste
      </h2>
      {early ? (
        <p className="lede">
          Keep logging what you wear; after a couple of weeks ootd starts to pick like you do.
          {decisions > 0 && ` ${plural(decisions, 'choice')} so far.`}
        </p>
      ) : (
        <>
          {statements.length > 0 ? (
            <ul className={s.taste}>
              {statements.map((line) => (
                <li key={line}>{line}.</li>
              ))}
            </ul>
          ) : (
            <p className="lede">No strong leanings yet: your picks are spread across styles, so ootd keeps trying a bit of everything.</p>
          )}
          <p className="muted small">
            Learned from {plural(decisions, 'choice')}: what you wore over what you passed, what you loved and what you skipped.
          </p>
        </>
      )}
      {comfort && <p className={s.comfort}>{comfort}</p>}
    </section>
  );
}

function RotationLine({ totals }: { totals: ReturnType<typeof buildReport>['totals'] }) {
  const notes = [
    totals.never_worn > 0 && `${totals.never_worn} ${totals.never_worn === 1 ? 'hasn’t' : 'haven’t'} been worn yet`,
    totals.waiting_for_wash > 0 && (
      <Link key="wash" href="/laundry">
        {totals.waiting_for_wash} {totals.waiting_for_wash === 1 ? 'is' : 'are'} waiting for the wash
      </Link>
    ),
  ].filter(Boolean);
  return (
    <>
      {totals.worn_in_window} of {plural(totals.active, 'piece')}.
      {notes.length > 0 && (
        <>
          {' '}
          {notes[0]}
          {notes.length > 1 && <> and {notes[1]}</>}.
        </>
      )}
    </>
  );
}

/** The last 12 weeks, Monday first, ending with today's week. */
function CalendarSection({ today, outfits, pieces }: { today: string; outfits: Awaited<ReturnType<typeof repo.listOutfits>>; pieces: Map<number, Piece> }) {
  const start = addDays(today, -WEEKDAYS.indexOf(weekdayOf(today)) - 7 * (WEEKS - 1));
  const byDay = Map.groupBy(
    outfits.filter((o) => o.worn_on >= start),
    (o) => o.worn_on,
  );
  const weeks: Day[][] = [];
  const months: (string | null)[] = [];
  for (let w = 0; w < WEEKS; w++) {
    const monday = addDays(start, 7 * w);
    const month = formatDay(monday, { month: 'short' });
    months.push(w === 0 || month !== formatDay(addDays(monday, -7), { month: 'short' }) ? month : null);
    weeks.push(
      Array.from({ length: 7 }, (_, d) => {
        const date = addDays(monday, d);
        if (date > today) return null;
        const looks = (byDay.get(date) ?? []).toReversed().map((o) => ({
          occasion: o.occasion,
          pieces: o.item_ids
            .map((id) => pieces.get(id))
            .filter((p): p is Piece => !!p)
            .map((p) => ({
              id: p.id,
              name: p.name,
              category: p.category,
              subcategory: p.subcategory,
              pattern: p.pattern,
              swatches: p.swatches,
              photo: p.photo,
            })),
        }));
        return { date, label: formatDay(date, { weekday: 'short', day: 'numeric', month: 'short' }), today: date === today, looks };
      }),
    );
  }
  const days = weeks.flat().filter((d) => d !== null);
  const loggedDays = days.filter((d) => d.looks.length).length;

  return (
    <section className={s.section} aria-labelledby="calendar-title">
      <h2 id="calendar-title" className="subhead">
        The last {WEEKS} weeks
      </h2>
      <p className="lede">
        {loggedDays ? `An outfit logged on ${loggedDays} of ${days.length} days.` : `Nothing logged in the last ${WEEKS} weeks.`}
      </p>
      <WearCalendar weeks={weeks} months={months} />
    </section>
  );
}

function MostWorn({ rows }: { rows: { piece: Piece; wears: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.wears));
  return (
    <section className={s.section} aria-labelledby="most-title">
      <h2 id="most-title" className="subhead">
        Most worn this month
      </h2>
      {rows.length === 0 ? (
        <p className="lede">Nothing logged in the last 30 days.</p>
      ) : (
        <ol className={s.meters}>
          {rows.map(({ piece: p, wears }) => (
            <li key={p.id}>
              <Link href={`/closet/${p.id}`} className={s.worn}>
                <Garment piece={p} />
                <span>
                  <span className={s.wornName}>{capitalize(p.name)}</span>
                  <span className={s.barRow}>
                    <span className={s.bar} style={{ width: `${(70 * wears) / max}%` }} />
                    {plural(wears, 'wear')}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Forgotten({ pieces, windowDays, never }: { pieces: Piece[]; windowDays: number; never: number }) {
  return (
    <section className={`${s.section} ${s.wide}`} aria-labelledby="forgotten-title">
      <h2 id="forgotten-title" className="subhead">
        Waiting for a turn
      </h2>
      {pieces.length === 0 ? (
        <p className="lede">Every piece has had a turn in the last {windowDays} days.</p>
      ) : (
        <>
          <p className="lede">
            {plural(pieces.length, 'piece')} not worn in the last {windowDays} days{never ? `, ${never} of them still unworn` : ''}. Put one in this
            week: Today already leans toward them.
          </p>
          <ul className="slot-row">
            {pieces.map((p) => (
              <li key={p.id}>
                <Link href={`/closet/${p.id}`} className={s.tile}>
                  <Garment piece={p} />
                  <span className="pick-name">{capitalize(p.name)}</span>
                  <span className="muted small">{lastWornText(p)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Colors({ pieces }: { pieces: Piece[] }) {
  const { groups, families, read } = closetColors(pieces.map((p) => ({ id: p.id, main: p.swatches[0]! })));
  const names = new Map(pieces.map((p) => [p.id, p.name]));
  const { dots, core } = layoutWheel(groups.map((g) => ({ ...g, pieces: g.ids.map((id) => ({ id, name: names.get(id)! })) })));
  const total = pieces.length;
  const pct = (n: number) => Math.round((100 * n) / total);

  return (
    <section className={`${s.section} ${s.wide}`} aria-labelledby="colors-title">
      <h2 id="colors-title" className="subhead">
        Your colors
      </h2>
      <p className="lede">{read}</p>
      <div className={s.colors}>
        <ColorWheel dots={dots} core={core} />
        <div className={s.families}>
          <p className="muted small">Each piece counted once, by its main color. Quieter colors sit closer to the middle.</p>
          <div className={s.famBar} role="img" aria-label={families.map((f) => `${f.family} ${pct(f.count)}%`).join(', ')}>
            {families.map((f) => (
              <span key={f.family} style={{ flexGrow: f.count, background: f.hex, color: isLight(f.hex) ? '#1a1917' : '#ffffff' }}>
                {f.count / total >= 0.1 ? `${pct(f.count)}%` : ''}
              </span>
            ))}
          </div>
          <ul className={s.legend}>
            {families.map((f) => (
              <li key={f.family}>
                <span className="chip-dot" style={{ background: f.hex }} aria-hidden="true" />
                {capitalize(f.family)} <b>{f.count}</b>
              </li>
            ))}
          </ul>
          <details className={s.list}>
            <summary>Every color as a list</summary>
            <ul>
              {groups.map((g) => (
                <li key={g.name}>
                  <span className="chip-dot" style={{ background: g.hex }} aria-hidden="true" />
                  {capitalize(g.name)} <span className="muted">{g.ids.length}</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </section>
  );
}

function Categories({ pieces }: { pieces: Piece[] }) {
  const count = (c: Category) => pieces.filter((p) => p.category === c).length;
  const rows = BODY_ORDER.map((c) => ({ c, n: count(c) })).filter((r) => r.n > 0);
  const max = Math.max(...rows.map((r) => r.n));
  const [tops, bottoms, onePieces] = [count('top'), count('bottom'), count('one_piece')];
  const pairs = tops * bottoms;
  const word = (c: Category, n: number) => (n === 1 ? CATEGORY_LABEL[c].one : CATEGORY_LABEL[c].many).toLowerCase();

  return (
    <section className={s.section} aria-labelledby="categories-title">
      <h2 id="categories-title" className="subhead">
        What’s in the closet
      </h2>
      <p className="lede">
        {tops} {word('top', tops)} for {bottoms} {word('bottom', bottoms)}
        {pairs > 0 ? `: ${plural(pairs, 'pairing')} before shoes and layers` : ''}
        {onePieces > 0 ? `, plus ${plural(onePieces, 'one-piece')}` : ''}.
      </p>
      <ul className={s.meters}>
        {rows.map(({ c, n }) => (
          <li key={c} className={s.meter}>
            <span>{CATEGORY_LABEL[c].many}</span>
            <span className={s.barRow}>
              <span className={s.bar} style={{ width: `${(70 * n) / max}%` }} />
              {n}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmptyCloset() {
  return (
    <div className="message">
      <h1 className="title">Insights</h1>
      <p className="lede">Once your closet has a few pieces and you log what you wear, this page shows how much of it you rotate and what you’ve forgotten.</p>
      <p className="actions">
        <Link href="/scan" className="btn btn-ink">
          Scan your clothes
        </Link>
      </p>
    </div>
  );
}
