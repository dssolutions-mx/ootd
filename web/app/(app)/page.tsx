import Link from 'next/link';
import { CATEGORIES } from '@ootd/types.ts';
import type { Category, Weather } from '@ootd/types.ts';
import * as repo from '@ootd/core/repo.ts';
import { weekdayOf } from '@ootd/core/rules.ts';
import { buildToday } from '@ootd/core/today.ts';
import { OccasionSheet, OccasionTrigger } from '@/components/OccasionSwitcher';
import { TodayView } from '@/components/TodayView';
import { WornToday } from '@/components/WornToday';
import { article, formatDay, plural, weatherSentence } from '@/lib/format';
import type { Piece } from '@/lib/piece';
import { getDb, getSettings, getToday, needsCity, requireAuth, toPiece } from '@/lib/server';

export default async function TodayPage({ searchParams }: PageProps<'/'>) {
  await requireAuth();
  const [db, settings, today, query] = await Promise.all([getDb(), getSettings(), getToday(), searchParams]);
  const requested = typeof query.occasion === 'string' ? query.occasion.toLowerCase() : '';
  const override = Object.hasOwn(settings.occasions, requested) ? requested : undefined;

  const [items, loggedToday] = await Promise.all([
    repo.listItems(db, { status: 'all' }),
    repo.listOutfits(db, { since: today, until: today }),
  ]);
  const pieces = new Map(items.map((i) => [i.id, toPiece(i, today)]));
  const city = settings.city?.name.split(',')[0] ?? null;

  if (!items.some((i) => i.status === 'active')) return <EmptyCloset />;
  if (await needsCity()) return <CityFirst />;

  const worn = loggedToday[0];
  if (worn) {
    return (
      <>
        <header className="today-head">
          <p className="dateline">{formatDay(today)}</p>
          <h1 className="display">You’re dressed.</h1>
          <p className="lede">
            Logged for {worn.occasion}
            {worn.weather && city ? `. ${weatherSentence(worn.weather, city)}` : '.'}
          </p>
        </header>
        <WornToday outfitId={worn.id} liked={worn.liked} pieces={worn.item_ids.map((id) => pieces.get(id)).filter((p): p is Piece => !!p)} />
      </>
    );
  }

  const plan = await buildToday(db, settings, { date: today, occasion: override });
  const used = new Set([...plan.suggestions.flatMap((s) => s.item_ids), ...CATEGORIES.flatMap((c) => plan.slots[c].map((x) => x.id))]);
  const slots = Object.fromEntries(CATEGORIES.map((c) => [c, plan.slots[c].map((x) => x.id)])) as Record<Category, number[]>;

  return (
    <>
      <header className="today-head">
        <p className="dateline">{formatDay(today)}</p>
        <h1 className="display">
          <WeatherLine weather={plan.weather} city={city} />{' '}
          {article(plan.occasion)} <OccasionTrigger current={plan.occasion} /> day.
        </h1>
        <OccasionSheet
          current={plan.occasion}
          options={Object.keys(settings.occasions)}
          usual={settings.routine[weekdayOf(today)]?.toLowerCase()}
          weekday={formatDay(today, { weekday: 'long' })}
        />
        {!city && (
          <p className="lede">
            <Link href="/settings">Set your city</Link> and ootd will dress you for the weather too.
          </p>
        )}
      </header>
      {plan.suggestions.length === 0 && <Shortfall slots={slots} dirty={plan.excluded.dirty} occasion={plan.occasion} />}
      <TodayView
        key={plan.suggestions.map((s) => s.item_ids.join('-')).join('|') || 'none'}
        suggestions={plan.suggestions.map((s) => ({ ids: s.item_ids, why: s.why }))}
        pieces={Object.fromEntries([...used].map((id) => [id, pieces.get(id)!]))}
        slots={slots}
        occasion={plan.occasion}
        overdueAfter={settings.repeat_window_days}
      />
    </>
  );
}

function WeatherLine({ weather, city }: { weather: Weather | null; city: string | null }) {
  if (weather && city) return <>{weatherSentence(weather, city)}</>;
  return null;
}

/** On a deployment the server's clock is UTC: the owner's city decides when their day starts. */
function CityFirst() {
  return (
    <div className="message">
      <h1 className="display">Where are you getting dressed?</h1>
      <p className="lede">Set your city once. It decides when your day starts (so tonight’s outfit isn’t logged for tomorrow) and the weather ootd dresses you for.</p>
      <div className="actions">
        <Link href="/settings" className="btn btn-ink">
          Set your city
        </Link>
      </div>
    </div>
  );
}

function EmptyCloset() {
  return (
    <div className="message">
      <h1 className="display">Your closet is empty.</h1>
      <p className="lede">Photograph a few pieces you own and ootd will start picking outfits from them, starting with today.</p>
      <div className="actions">
        <Link href="/scan" className="btn btn-ink">
          Scan your clothes
        </Link>
      </div>
      <p className="muted small">
        Just trying it out? Run <code>ootd init --sample</code> to fill the closet with example pieces.
      </p>
    </div>
  );
}

/** Says which part of an outfit is missing and the likely fix. */
function Shortfall({ slots, dirty, occasion }: { slots: Record<Category, number[]>; dirty: number; occasion: string }) {
  const gaps: string[] = [];
  if (!slots.one_piece.length && !slots.top.length) gaps.push('tops');
  if (!slots.one_piece.length && !slots.bottom.length) gaps.push('bottoms');
  if (!slots.shoes.length) gaps.push('shoes');
  const missing = gaps.length ? gaps.join(' or ') : 'complete outfit';
  return (
    <div className="message">
      <h2 className="title">{gaps.length ? `No ${missing} fit today.` : 'No complete outfit fits today.'}</h2>
      {dirty > 0 ? (
        <p className="lede">
          {plural(dirty, 'piece is', 'pieces are')} waiting for the wash. Mark them clean and they’re back in rotation.
        </p>
      ) : (
        <p className="lede">Nothing clean matches {article(occasion).toLowerCase()} {occasion} day in this weather. Try another occasion, or add more pieces.</p>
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
