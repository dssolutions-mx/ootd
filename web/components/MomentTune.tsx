'use client';

import { useTransition } from 'react';
import { overrideActive } from '@ootd/core/override.ts';
import { MOODS } from '@ootd/types.ts';
import type { MomentOverride, Mood } from '@ootd/types.ts';
import { setMomentOverride } from '@/lib/actions';
import type { MomentView } from '@/lib/day';
import { useToast } from './Toast';

type Tune = Pick<MomentView, 'occasion' | 'formality' | 'baseFormality' | 'override' | 'forecastTemp' | 'forecastRain'>;

const MOOD_LABEL: Record<Mood, string> = { neutral: 'Neutral', earthy: 'Earthy', dark: 'Dark', bright: 'Bright' };

/** Formality, temperature, rain and a color mood for this moment of today. A reset puts the forecast back. */
export function MomentTune({ occasion, formality, baseFormality, override, forecastTemp, forecastRain }: Tune) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const active = overrideActive(override);
  const temp = override.temp_c ?? forecastTemp;
  const rain = override.rain ?? forecastRain ?? 0;

  const save = (next: MomentOverride | null) =>
    start(async () => {
      const res = await setMomentOverride(occasion, next);
      if (!res.ok) toast({ message: res.error });
    });

  const shiftFormality = (delta: number) => {
    let min = formality.min + delta;
    let max = formality.max + delta;
    if (min < 1) {
      max += 1 - min;
      min = 1;
    }
    if (max > 5) {
      min -= max - 5;
      max = 5;
    }
    min = Math.max(1, min);
    max = Math.min(5, max);
    save({
      ...override,
      formality_min: min === baseFormality.min ? null : min,
      formality_max: max === baseFormality.max ? null : max,
    });
  };

  const nudgeTemp = (delta: number) => {
    const from = temp ?? 18;
    const next = Math.round(Math.min(50, Math.max(-40, from + delta)) * 10) / 10;
    const backToForecast = forecastTemp != null && Math.abs(next - forecastTemp) < 0.05;
    save({ ...override, temp_c: backToForecast ? null : next });
  };

  const nudgeRain = (delta: number) => {
    const next = Math.min(100, Math.max(0, rain + delta));
    const back = forecastRain != null ? next === forecastRain : next === 0;
    save({ ...override, rain: back ? null : next });
  };

  return (
    <div className="tune" aria-busy={pending || undefined}>
      <div className="tune-head">
        <h3 className="subhead">For this moment</h3>
        {active && (
          <button type="button" className="text-btn" disabled={pending} onClick={() => save(null)}>
            Reset
          </button>
        )}
      </div>
      <p className="tune-note">{active ? `Just for ${occasion} today. Your usual settings stay as they are.` : 'The forecast and your usual range. Change them for today only.'}</p>
      <div className="tune-row">
        <span className="tune-label">Formality</span>
        <span className="tune-step">
          <button type="button" disabled={pending || formality.min <= 1} onClick={() => shiftFormality(-1)} aria-label="Less formal">
            −
          </button>
          <span>
            {formality.min}–{formality.max}
            {(override.formality_min != null || override.formality_max != null) && <span className="tune-was"> was {baseFormality.min}–{baseFormality.max}</span>}
          </span>
          <button type="button" disabled={pending || formality.max >= 5} onClick={() => shiftFormality(1)} aria-label="More formal">
            +
          </button>
        </span>
      </div>
      <div className="tune-row">
        <span className="tune-label">Temperature</span>
        <span className="tune-step">
          <button type="button" disabled={pending} onClick={() => nudgeTemp(-2)}>
            Colder
          </button>
          <span>
            {temp == null ? 'No forecast' : `${temp}°`}
            {override.temp_c != null && forecastTemp != null && <span className="tune-was"> forecast {forecastTemp}°</span>}
          </span>
          <button type="button" disabled={pending} onClick={() => nudgeTemp(2)}>
            Warmer
          </button>
        </span>
      </div>
      <div className="tune-row">
        <span className="tune-label">Rain</span>
        <span className="tune-step">
          <button type="button" disabled={pending || rain <= 0} onClick={() => nudgeRain(-10)} aria-label="Less rain">
            −
          </button>
          <span>
            {rain}%{override.rain != null && forecastRain != null && <span className="tune-was"> forecast {forecastRain}%</span>}
          </span>
          <button type="button" disabled={pending || rain >= 100} onClick={() => nudgeRain(10)} aria-label="More rain">
            +
          </button>
        </span>
      </div>
      <div className="tune-moods" role="group" aria-label="Color mood">
        {MOODS.map((mood) => (
          <button
            key={mood}
            type="button"
            className="tune-mood"
            aria-pressed={override.mood === mood}
            disabled={pending}
            onClick={() => save({ ...override, mood: override.mood === mood ? null : mood })}
          >
            {MOOD_LABEL[mood]}
          </button>
        ))}
      </div>
    </div>
  );
}
