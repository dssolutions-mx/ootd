import type { City, DateString, Weather } from '../types.ts';

const TIMEOUT_MS = 5000;

/** Looks up a city with Open-Meteo geocoding (free, no key). Throws when nothing matches. */
export async function geocodeCity(name: string, fetchImpl: typeof fetch = fetch): Promise<City> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '1' })}`;
  let body: { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number; timezone: string }[] };
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = await res.json();
  } catch (err) {
    throw new Error(`City lookup for "${name}" failed: ${(err as Error).message}`);
  }
  const hit = body.results?.[0];
  if (!hit) throw new Error(`No city matches "${name}". Try the plain city name, e.g. "Monterrey".`);
  return {
    // Set drops repeats like "Singapore, Singapore".
    name: [...new Set([hit.name, hit.admin1, hit.country].filter(Boolean))].join(', '),
    latitude: hit.latitude,
    longitude: hit.longitude,
    timezone: hit.timezone,
  };
}

/** The day's forecast, or null when it can't be had: weather is optional, so this never throws. */
const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; weather: Weather }>();

/** Forecasts barely move within half an hour; a long-lived server (the web app) shouldn't refetch on every page view. */
export async function getWeather(city: City, date: DateString, fetchImpl: typeof fetch = fetch): Promise<Weather | null> {
  if (fetchImpl !== fetch) return fetchWeather(city, date, fetchImpl); // injected fetch (tests): never cached
  const key = `${city.latitude},${city.longitude},${date}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.weather;
  const weather = await fetchWeather(city, date, fetchImpl);
  if (weather) cache.set(key, { at: Date.now(), weather }); // failures aren't cached: retry next time
  return weather;
}

async function fetchWeather(city: City, date: DateString, fetchImpl: typeof fetch): Promise<Weather | null> {
  const params = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
    timezone: city.timezone,
    start_date: date,
    end_date: date,
  });
  try {
    const res = await fetchImpl(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null; // includes a date outside the forecast range (HTTP 400)
    const daily = (await res.json()).daily ?? {};
    const [max, min, rain, code] = [daily.temperature_2m_max, daily.temperature_2m_min, daily.precipitation_probability_max, daily.weather_code].map((v) => v?.[0]);
    if (![max, min, rain, code].every((v) => typeof v === 'number')) return null;
    return {
      date,
      temp_max_c: round1(max),
      temp_min_c: round1(min),
      precipitation_probability: rain,
      weather_code: code,
      summary: describeWeatherCode(code),
    };
  } catch {
    return null;
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// WMO weather interpretation codes, as documented by Open-Meteo.
const WMO: Record<number, string> = {
  0: 'clear', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast',
  45: 'fog', 48: 'fog',
  51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle',
  61: 'rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain',
  71: 'snow', 73: 'snow', 75: 'heavy snow', 77: 'snow',
  80: 'rain showers', 81: 'rain showers', 82: 'heavy rain showers',
  85: 'snow showers', 86: 'snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail',
};

export function describeWeatherCode(code: number): string {
  return WMO[code] ?? 'unknown';
}
