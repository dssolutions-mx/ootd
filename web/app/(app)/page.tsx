import Link from 'next/link';
import { CATEGORIES } from '@ootd/types.ts';
import type { Category } from '@ootd/types.ts';
import * as repo from '@ootd/core/repo.ts';
import { emptyOverride } from '@ootd/core/override.ts';
import { formalityFor, momentsFor, normalizeMoments } from '@ootd/core/rules.ts';
import { MAX_MOMENTS } from '@ootd/core/validate.ts';
import { planDay, rememberShown } from '@ootd/core/wear.ts';
import { DayView } from '@/components/DayView';
import { daySentence, eveningTemp, momentStates, placeOf, withLogged, type MomentView } from '@/lib/day';
import { formatDay, weatherSentence } from '@/lib/format';
import { getDb, getSettings, getToday, needsCity, requireAuth, toPiece } from '@/lib/server';

export default async function TodayPage({ searchParams }: PageProps<'/'>) {
  await requireAuth();
  const [db, settings, today, query] = await Promise.all([getDb(), getSettings(), getToday(), searchParams]);
  // ?occasion=x: a one-moment view of x (logging it still adds it to the day, via withLogged).
  const requested = typeof query.occasion === 'string' ? query.occasion.toLowerCase() : '';
  const override = Object.hasOwn(settings.occasions, requested) ? requested : undefined;

  const [items, loggedToday, stored] = await Promise.all([
    repo.listItems(db, { status: 'all' }),
    repo.listOutfits(db, { since: today, until: today }),
    repo.getDayPlan(db, today),
  ]);
  if (!items.some((i) => i.status === 'active')) return <EmptyCloset />;
  if (await needsCity()) return <CityFirst />;

  const storedMoments = normalizeMoments(stored);
  const planned = storedMoments.length ? storedMoments : momentsFor(today, settings);
  const day = await planDay(db, settings, { date: today, occasions: override ? [override] : withLogged(planned, loggedToday) });
  // What this page shows is what "Wore it" is compared against when ootd learns (the latest view wins).
  await rememberShown(db, today, day);
  const pieces = new Map(items.map((i) => [i.id, toPiece(i, today)]));
  const moments: MomentView[] = day.moments.map((m) => ({
    occasion: m.occasion,
    active: m.active,
    evening: m.evening,
    carryFrom: m.carry_from,
    suggestions: m.suggestions.map((s) => ({ ids: s.item_ids, why: s.why, carried: s.carried })),
    slots: Object.fromEntries(CATEGORIES.map((c) => [c, m.slots[c].map((x) => x.id)])) as Record<Category, number[]>,
    dirty: m.excluded.dirty,
    worn: m.worn && { id: m.worn.id, liked: m.worn.liked, ids: m.worn.item_ids },
    baseFormality: formalityFor(m.occasion, settings),
    formality: m.formality,
    override: m.override ?? emptyOverride(),
    forecastTemp: day.weather ? (m.evening ? eveningTemp(day.weather) : day.weather.temp_max_c) : null,
    forecastRain: day.weather ? day.weather.precipitation_probability : null,
  }));
  const used = new Set(moments.flatMap((m) => [...m.suggestions.flatMap((s) => s.ids), ...CATEGORIES.flatMap((c) => m.slots[c]), ...(m.worn?.ids ?? [])]));

  const city = settings.city?.name.split(',')[0] ?? null;
  const weather = day.weather && city ? weatherSentence(day.weather, city) : null;
  const dressed = momentStates(moments).every((s) => s === 'logged');
  const weekday = formatDay(today, { weekday: 'long' });
  const flag = (o: string) => (settings.occasions[o]?.active ? 'Sportswear' : settings.occasions[o]?.evening ? 'Evening' : undefined);

  return (
    <>
      <header className="today-head day-head">
        <p className="dateline">{formatDay(today)}</p>
        <h1 className="display">
          {dressed ? (moments.length > 1 ? 'You’re dressed for the whole day.' : 'You’re dressed.') : [weather, daySentence(day.occasions)].filter(Boolean).join(' ')}
        </h1>
        {dressed && weather && <p className="lede">{weather}</p>}
        {override && (
          <p className="lede">
            Just {placeOf(override)} for now. <Link href="/">See your whole day</Link>
          </p>
        )}
        {!city && (
          <p className="lede">
            <Link href="/settings">Set your city</Link> and ootd will dress you for the weather too.
          </p>
        )}
      </header>
      <DayView
        moments={moments}
        occasions={planned}
        pieces={Object.fromEntries([...used].flatMap((id) => (pieces.has(id) ? [[id, pieces.get(id)!]] : [])))}
        overdueAfter={settings.repeat_window_days}
        editable={!override}
        custom={storedMoments.length > 0 && day.custom}
        weekday={weekday}
        options={Object.keys(settings.occasions).map((occasion) => ({ occasion, hint: flag(occasion) }))}
        maxMoments={MAX_MOMENTS}
        evening={day.weather ? eveningTemp(day.weather) : null}
      />
    </>
  );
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
