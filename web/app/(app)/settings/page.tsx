import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { MAX_MOMENTS } from '@ootd/core/validate.ts';
import { ChevronDown } from '@/components/icons';
import { BandsForm, CityForm, NumbersForm, OccasionsForm, RoutineForm, WashForm } from '@/components/settings/SettingsForms';
import s from '@/components/settings/settings.module.css';
import { logout } from '@/lib/actions';
import { authMode } from '@/lib/auth';
import { getDb, getPhotos, getSettings, requireAuth } from '@/lib/server';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  await requireAuth();
  const [settings, db] = await Promise.all([getSettings(), getDb()]);
  const photos = getPhotos();
  // Keys remount a form when its stored value changes (a reset, or a save from the CLI), so fields never show stale values.
  const key = (v: unknown) => JSON.stringify(v);

  return (
    <div className={s.page}>
      <h1 className="title">Settings</h1>

      <Section id="city" title="City" lede="For the weather. Its time zone also decides when your day starts.">
        <CityForm city={settings.city} />
      </Section>

      <Section
        id="week"
        title="Your week"
        lede={`Your usual day, moment by moment: the gym, then the office, say. Up to ${MAX_MOMENTS} a day, in the order you live them. To change just one day, use Today.`}
      >
        <RoutineForm
          key={key([settings.routine, settings.occasions])}
          routine={settings.routine}
          occasions={Object.keys(settings.occasions)}
          max={MAX_MOMENTS}
        />
      </Section>

      <Section
        id="occasions"
        title="Occasions"
        lede="How dressed up each occasion is, from 1 (gym and lounge) to 5 (suit). Sportswear means a full change in and out of it; evening ones are dressed for the evening’s temperature."
      >
        <OccasionsForm key={key(settings.occasions)} occasions={settings.occasions} />
      </Section>

      <Section id="laundry" title="Laundry" lede="How many wears before a piece goes in the wash. Applies to pieces you add from now on; edit a piece to change its own limit.">
        <WashForm key={key(settings.wash_defaults)} wash={settings.wash_defaults} />
      </Section>

      <details className={`${s.section} ${s.advanced}`}>
        <summary>
          Advanced
          <ChevronDown />
        </summary>
        <div>
          <Section id="bands" title="Weather bands" lede="How warm the pieces should be for the day’s high, and when to add a coat. The first band whose temperature covers the day applies.">
            <BandsForm key={key(settings.warmth_bands)} bands={settings.warmth_bands} />
          </Section>
          <Section id="windows" title="Rain and repeats" lede="When rain calls for a coat, how soon an outfit may repeat, and when Insights counts a piece as waiting for a turn.">
            <NumbersForm
              key={key([settings.rain_outerwear_threshold, settings.repeat_window_days, settings.neglect_window_days])}
              rain={settings.rain_outerwear_threshold}
              repeat={settings.repeat_window_days}
              neglect={settings.neglect_window_days}
            />
          </Section>
        </div>
      </details>

      <Section id="data" title="Your data" lede="Everything stays in your own storage. Download it any time.">
        <dl className={s.facts}>
          <dt>Database</dt>
          <dd>{db.kind === 'neon' ? 'Neon Postgres' : 'On this computer (PGlite)'}</dd>
          <dt>Photos</dt>
          <dd>{photos.kind === 'blob' ? 'Vercel Blob, private' : 'On this computer'}</dd>
        </dl>
        <p className={s.footer}>
          <a href="/export" className="btn" download>
            Download your data
          </a>
          <span className="muted small">JSON with every piece, outfit and setting. Photos stay where they are.</span>
        </p>
      </Section>

      {authMode() === 'locked' && (
        <form action={logout}>
          <button type="submit" className="btn">
            Lock this device
          </button>
        </form>
      )}
    </div>
  );
}

function Section({ id, title, lede, children }: { id: string; title: string; lede: string; children: ReactNode }) {
  return (
    <section className={s.section} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="subhead">
        {title}
      </h2>
      <p className="lede">{lede}</p>
      {children}
    </section>
  );
}
