import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeWeatherCode, geocodeCity, getWeather } from '../src/adapters/weather.ts';
import type { City } from '../src/types.ts';

/** A fetch stub that records the URLs it was called with and answers with `respond`. */
function stubFetch(respond: () => Response | Promise<Response>) {
  const urls: URL[] = [];
  const inits: (RequestInit | undefined)[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(new URL(String(input)));
    inits.push(init);
    return respond();
  }) as typeof fetch;
  return { urls, inits, fetchImpl };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const monterrey: City = { name: 'Monterrey, Nuevo León, Mexico', latitude: 25.67, longitude: -100.31, timezone: 'America/Monterrey' };

test('geocodeCity returns name with region and country, coordinates and timezone', async () => {
  const { urls, fetchImpl } = stubFetch(() =>
    json({ results: [{ name: 'Monterrey', admin1: 'Nuevo León', country: 'Mexico', latitude: 25.67, longitude: -100.31, timezone: 'America/Monterrey' }] }),
  );
  assert.deepEqual(await geocodeCity('Monterrey', fetchImpl), monterrey);
  const url = urls[0]!;
  assert.equal(url.origin + url.pathname, 'https://geocoding-api.open-meteo.com/v1/search');
  assert.equal(url.searchParams.get('name'), 'Monterrey');
  assert.equal(url.searchParams.get('count'), '1');
});

test('geocodeCity drops a region that repeats the city name', async () => {
  const { fetchImpl } = stubFetch(() => json({ results: [{ name: 'Singapore', admin1: 'Singapore', country: 'Singapore', latitude: 1.3, longitude: 103.8, timezone: 'Asia/Singapore' }] }));
  assert.equal((await geocodeCity('Singapore', fetchImpl)).name, 'Singapore');
});

test('geocodeCity throws a clear error when nothing matches', async () => {
  const { fetchImpl } = stubFetch(() => json({ generationtime_ms: 0.5 }));
  await assert.rejects(geocodeCity('Nowhereville', fetchImpl), /No city matches "Nowhereville"/);
});

test('geocodeCity throws a clear error when the request fails', async () => {
  await assert.rejects(geocodeCity('Monterrey', stubFetch(() => json({}, 500)).fetchImpl), /City lookup for "Monterrey" failed: HTTP 500/);
  await assert.rejects(geocodeCity('Monterrey', stubFetch(() => Promise.reject(new TypeError('fetch failed'))).fetchImpl), /failed: fetch failed/);
});

test('getWeather maps the daily forecast and rounds to 1 decimal', async () => {
  const { urls, inits, fetchImpl } = stubFetch(() =>
    json({ daily:{ time: ['2026-12-10'], temperature_2m_max: [24.37], temperature_2m_min: [12.04], precipitation_probability_max: [35], weather_code: [61] } }),
  );
  assert.deepEqual(await getWeather(monterrey, '2026-12-10', fetchImpl), {
    date: '2026-12-10',
    temp_max_c: 24.4,
    temp_min_c: 12,
    precipitation_probability: 35,
    weather_code: 61,
    summary: 'rain',
  });
  const url = urls[0]!;
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    latitude: '25.67',
    longitude: '-100.31',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
    timezone: 'America/Monterrey',
    start_date: '2026-12-10',
    end_date: '2026-12-10',
  });
  assert.ok(inits[0]?.signal instanceof AbortSignal, 'request has a timeout signal');
});

test('getWeather returns null instead of throwing', async (t) => {
  const cases: Record<string, () => Response | Promise<Response>> = {
    'network error': () => Promise.reject(new TypeError('fetch failed')),
    timeout: () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
    'non-OK (date out of range)': () => json({ error: true, reason: "Parameter 'start_date' is out of allowed range" }, 400),
    'missing values': () => json({ daily: { time: ['2026-12-10'], temperature_2m_max: [null], temperature_2m_min: [10], precipitation_probability_max: [0], weather_code: [0] } }),
    'no daily block': () => json({}),
    'not JSON': () => new Response('<html>oops</html>'),
  };
  for (const [name, respond] of Object.entries(cases)) {
    await t.test(name, async () => assert.equal(await getWeather(monterrey, '2026-12-10', stubFetch(respond).fetchImpl), null));
  }
});

test('describeWeatherCode summarizes WMO codes', () => {
  assert.equal(describeWeatherCode(0), 'clear');
  assert.equal(describeWeatherCode(2), 'partly cloudy');
  assert.equal(describeWeatherCode(45), 'fog');
  assert.equal(describeWeatherCode(53), 'drizzle');
  assert.equal(describeWeatherCode(65), 'heavy rain');
  assert.equal(describeWeatherCode(73), 'snow');
  assert.equal(describeWeatherCode(81), 'rain showers');
  assert.equal(describeWeatherCode(95), 'thunderstorm');
  assert.equal(describeWeatherCode(42), 'unknown');
});
