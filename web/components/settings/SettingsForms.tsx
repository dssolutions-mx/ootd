'use client';
import { useId, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { CATEGORIES, WEEKDAYS } from '@ootd/types.ts';
import type { Category, Settings } from '@ootd/types.ts';
import { capitalize, CATEGORY_LABEL } from '@/lib/piece';
import { findCity, resetSettings, saveCity, saveSettings } from '@/lib/settings-actions';
import { useToast } from '../Toast';
import s from './settings.module.css';

type Key = Exclude<keyof Settings, 'city'>;

/** Save and reset for one section. The form's own fields already show the new values, so there is nothing to roll back. */
function useSection(label: string, current: Partial<Settings>) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const save = (patch: Partial<Record<Key, unknown>>) =>
    start(async () => {
      const res = await saveSettings(patch);
      setError(res.ok ? null : res.error);
      if (res.ok) toast({ message: `${label} saved.` });
    });
  const reset = () =>
    start(async () => {
      const res = await resetSettings(Object.keys(current));
      setError(res.ok ? null : res.error);
      if (!res.ok) return;
      toast({
        message: `${label} reset to defaults.`,
        action: { label: 'Undo', run: () => void saveSettings(current).then((r) => toast({ message: r.ok ? `${label} restored.` : r.error })) },
      });
    });
  return { pending, error, save, reset };
}

function Footer({ label, pending, error, onReset }: { label: string; pending: boolean; error: string | null; onReset: () => void }) {
  return (
    <div className={s.footer}>
      <button type="submit" className="btn btn-ink" disabled={pending}>
        {pending ? 'Saving…' : `Save ${label.toLowerCase()}`}
      </button>
      <button type="button" className="text-btn" disabled={pending} onClick={onReset}>
        Reset to defaults
      </button>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const submit = (fn: (form: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  fn(new FormData(e.currentTarget));
};

const Scale = ({ name, value, label }: { name: string; value: number; label: string }) => (
  <select name={name} defaultValue={value} className={s.control} aria-label={label}>
    {[1, 2, 3, 4, 5].map((n) => (
      <option key={n} value={n}>
        {n}
      </option>
    ))}
  </select>
);

// ---- city ----

export function CityForm({ city }: { city: Settings['city'] }) {
  const [query, setQuery] = useState('');
  const [match, setMatch] = useState<NonNullable<Settings['city']> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const errorId = useId();

  const look = () =>
    start(async () => {
      const res = await findCity(query);
      setError(res.ok ? null : res.error);
      setMatch(res.ok ? res.city : null);
    });
  const use = () =>
    start(async () => {
      const res = await saveCity(query);
      if (!res.ok) return setError(res.error);
      setMatch(null);
      setQuery('');
      toast({ message: `City saved: ${res.city.name.split(',')[0]}.`, detail: 'Today dresses you for its weather.' });
    });

  return (
    <>
      {city ? (
        <p>
          <span className={s.current}>{city.name}</span>
          <br />
          <span className="muted small">Time zone {city.timezone}</span>
        </p>
      ) : (
        <p className="muted">No city yet, so outfits ignore the weather.</p>
      )}
      <form className={s.search} role="search" onSubmit={submit(look)}>
        <label htmlFor="city-q" className="visually-hidden">
          City
        </label>
        <input
          id="city-q"
          className={s.control}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={city ? 'Search for another city' : 'Search for your city'}
          autoComplete="address-level2"
          maxLength={100}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <button type="submit" className="btn" disabled={pending || !query.trim()}>
          {pending && !match ? 'Looking…' : 'Look up'}
        </button>
      </form>
      {error && (
        <p id={errorId} className="error-text" role="alert">
          {error}
        </p>
      )}
      {match && (
        <div className={s.match} role="status">
          <p>
            <span className={s.current}>{match.name}</span>
            <br />
            <span className="muted small">
              Time zone {match.timezone}, {match.latitude.toFixed(2)}°, {match.longitude.toFixed(2)}°
            </span>
          </p>
          <div className={s.actions}>
            <button type="button" className="btn btn-ink" disabled={pending} onClick={use}>
              {pending ? 'Saving…' : 'Use this city'}
            </button>
            <button type="button" className="text-btn" onClick={() => setMatch(null)}>
              Not this one
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// ---- week ----

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function RoutineForm({ routine, occasions }: { routine: Settings['routine']; occasions: string[] }) {
  const { pending, error, save, reset } = useSection('Week', { routine });
  // An occasion that was reset away still shows, so saving the week never changes a day by accident.
  const options = [...new Set([...occasions, ...Object.values(routine)])];
  return (
    <form onSubmit={submit((f) => save({ routine: Object.fromEntries(WEEKDAYS.map((d) => [d, f.get(d)])) }))}>
      <div className={s.rows}>
        {WEEKDAYS.map((d, n) => (
          <label key={d} className={s.row}>
            <span>{DAY_NAMES[n]}</span>
            <select name={d} defaultValue={routine[d]} className={s.control}>
              {options.map((o) => (
                <option key={o} value={o}>
                  {capitalize(o)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <Footer label="Week" pending={pending} error={error} onReset={reset} />
    </form>
  );
}

// ---- occasions ----

export function OccasionsForm({ occasions }: { occasions: Settings['occasions'] }) {
  const { pending, error, save, reset } = useSection('Occasions', { occasions });
  const names = Object.keys(occasions);
  const collect = (f: FormData) => {
    const out: Record<string, { min: number; max: number }> = {};
    for (const name of names) out[name] = { min: Number(f.get(`min:${name}`)), max: Number(f.get(`max:${name}`)) };
    const added = String(f.get('new-name') ?? '').trim();
    if (added) out[added] = { min: Number(f.get('new-min')), max: Number(f.get('new-max')) };
    save({ occasions: out });
  };
  return (
    <form onSubmit={submit(collect)}>
      <div className={s.rows}>
        {names.map((name) => (
          <div key={name} className={s.row}>
            <span>{capitalize(name)}</span>
            <span className={s.controls}>
              <Scale name={`min:${name}`} value={occasions[name]!.min} label={`${name}, least formal`} />
              to
              <Scale name={`max:${name}`} value={occasions[name]!.max} label={`${name}, most formal`} />
            </span>
          </div>
        ))}
      </div>
      <div className={s.add}>
        <input name="new-name" className={s.control} placeholder="Add an occasion, e.g. wedding" maxLength={40} aria-label="New occasion" />
        <span className={s.controls}>
          <Scale name="new-min" value={2} label="New occasion, least formal" />
          to
          <Scale name="new-max" value={3} label="New occasion, most formal" />
        </span>
      </div>
      <Footer label="Occasions" pending={pending} error={error} onReset={reset} />
    </form>
  );
}

// ---- laundry ----

const WEAR_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30];

function Wears({ name, value, label }: { name: string; value: number | null; label: string }) {
  const steps = value === null || WEAR_STEPS.includes(value) ? WEAR_STEPS : [...WEAR_STEPS, value].sort((a, b) => a - b);
  return (
    <select name={name} defaultValue={value ?? 'never'} className={s.control} aria-label={label}>
      <option value="never">Never</option>
      {steps.map((n) => (
        <option key={n} value={n}>
          {n === 1 ? 'Every wear' : `After ${n} wears`}
        </option>
      ))}
    </select>
  );
}

export function WashForm({ wash }: { wash: Settings['wash_defaults'] }) {
  const { pending, error, save, reset } = useSection('Wash limits', { wash_defaults: wash });
  const keys = Object.keys(wash);
  const isCategory = (k: string): k is Category => (CATEGORIES as readonly string[]).includes(k);
  const types = keys.filter((k) => !isCategory(k)).sort();
  const categories = CATEGORIES.filter((c) => keys.includes(c));
  const wears = (v: FormDataEntryValue | null) => (v === 'never' ? null : Number(v));
  const collect = (f: FormData) => {
    const out: Record<string, number | null> = Object.fromEntries(keys.map((k) => [k, wears(f.get(`w:${k}`))]));
    const added = String(f.get('new-type') ?? '').trim();
    if (added) out[added] = wears(f.get('new-wears'));
    save({ wash_defaults: out });
  };
  const row = (k: string, label: string) => (
    <div key={k} className={s.row}>
      <span>{label}</span>
      <Wears name={`w:${k}`} value={wash[k] ?? null} label={`${label}: wash`} />
    </div>
  );
  return (
    <form onSubmit={submit(collect)}>
      <div className={s.rows}>{types.map((k) => row(k, capitalize(k)))}</div>
      <div className={s.add}>
        <input name="new-type" className={s.control} placeholder="Add a type, e.g. linen shirt" maxLength={40} aria-label="New type of piece" />
        <Wears name="new-wears" value={2} label="New type: wash" />
      </div>
      <p className={s.group}>Anything else, by category</p>
      <div className={s.rows}>{categories.map((c) => row(c, CATEGORY_LABEL[c].many))}</div>
      <Footer label="Wash limits" pending={pending} error={error} onReset={reset} />
    </form>
  );
}

// ---- advanced ----

type Band = Settings['warmth_bands'][number] & { id: number };

export function BandsForm({ bands }: { bands: Settings['warmth_bands'] }) {
  const { pending, error, save, reset } = useSection('Weather bands', { warmth_bands: bands });
  const [rows, setRows] = useState<Band[]>(() => bands.toSorted((a, b) => a.max_temp_c - b.max_temp_c).map((b, id) => ({ ...b, id })));
  const collect = (f: FormData) =>
    save({
      warmth_bands: rows.map(({ id }) => ({
        max_temp_c: f.get(`t:${id}`) === '' ? Number.NaN : Number(f.get(`t:${id}`)),
        warmth: [Number(f.get(`lo:${id}`)), Number(f.get(`hi:${id}`))],
        outerwear: f.get(`o:${id}`) === 'on',
      })),
    });
  const add = () => {
    const last = rows.at(-1);
    setRows([...rows, { id: Math.max(-1, ...rows.map((r) => r.id)) + 1, max_temp_c: (last?.max_temp_c ?? 15) + 5, warmth: [1, 3], outerwear: false }]);
  };
  return (
    <form onSubmit={submit(collect)}>
      <table className={s.bands}>
        <thead>
          <tr>
            <th scope="col">Day’s high up to</th>
            <th scope="col">Warmth</th>
            <th scope="col">Coat</th>
            <th scope="col">
              <span className="visually-hidden">Remove</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={r.id}>
              <td>
                <span className={s.controls}>
                  <input
                    name={`t:${r.id}`}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    defaultValue={r.max_temp_c}
                    className={`${s.control} ${s.num}`}
                    aria-label={`Row ${n + 1}: day's high up to, °C`}
                  />
                  °C
                </span>
              </td>
              <td>
                <span className={s.controls}>
                  <Scale name={`lo:${r.id}`} value={r.warmth[0]} label={`Row ${n + 1}: lightest`} />–
                  <Scale name={`hi:${r.id}`} value={r.warmth[1]} label={`Row ${n + 1}: warmest`} />
                </span>
              </td>
              <td>
                <label className={s.check}>
                  <input type="checkbox" name={`o:${r.id}`} defaultChecked={r.outerwear} />
                  <span className="visually-hidden">Row {n + 1}: suggest a coat or jacket</span>
                </label>
              </td>
              <td>
                <button type="button" className="text-btn" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} disabled={rows.length < 2}>
                  Remove<span className="visually-hidden"> row {n + 1}</span>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="text-btn" onClick={add}>
        Add a band
      </button>
      <Footer label="Weather bands" pending={pending} error={error} onReset={reset} />
    </form>
  );
}

export function NumbersForm({ rain, repeat, neglect }: { rain: number; repeat: number; neglect: number }) {
  const { pending, error, save, reset } = useSection('Windows', {
    rain_outerwear_threshold: rain,
    repeat_window_days: repeat,
    neglect_window_days: neglect,
  });
  const num = (f: FormData, k: string) => Number(f.get(k));
  const field = (name: Key, label: ReactNode, value: number, unit: string, min: number, max: number) => (
    <label className={s.row}>
      <span>{label}</span>
      <span className={s.controls}>
        <input name={name} type="number" inputMode="numeric" min={min} max={max} step={1} required defaultValue={value} className={`${s.control} ${s.num}`} />
        {unit}
      </span>
    </label>
  );
  return (
    <form
      onSubmit={submit((f) =>
        save({
          rain_outerwear_threshold: num(f, 'rain_outerwear_threshold'),
          repeat_window_days: num(f, 'repeat_window_days'),
          neglect_window_days: num(f, 'neglect_window_days'),
        }),
      )}
    >
      <div className={s.rows}>
        {field('rain_outerwear_threshold', 'Suggest a coat when rain is at least this likely', rain, '%', 0, 100)}
        {field('repeat_window_days', 'Don’t repeat a whole outfit within', repeat, 'days', 1, 365)}
        {field('neglect_window_days', 'Count a piece as waiting for a turn after', neglect, 'days', 1, 365)}
      </div>
      <Footer label="Windows" pending={pending} error={error} onReset={reset} />
    </form>
  );
}
