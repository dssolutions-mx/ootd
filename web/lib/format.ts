import type { Weather } from '@ootd/types.ts';

/** 'YYYY-MM-DD' → 'Thursday 10 December'. Dates are already in the owner's timezone, so format them as UTC. */
export function formatDay(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }): string {
  return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

/** "Clear, 6 to 15° in Lisbon." with the rain chance when it matters. */
export function weatherSentence(weather: Weather, city: string): string {
  const lo = Math.round(weather.temp_min_c);
  const hi = Math.round(weather.temp_max_c);
  const rain = weather.precipitation_probability >= 30 ? `, ${weather.precipitation_probability}% chance of rain` : '';
  const sky = weather.summary === 'unknown' ? 'Today' : weather.summary.charAt(0).toUpperCase() + weather.summary.slice(1);
  return `${sky}, ${lo} to ${hi}° in ${city}${rain}.`;
}

export const article = (word: string) => (/^[aeiou]/i.test(word) ? 'An' : 'A');

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
