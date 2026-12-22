import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findVenue, geocodeCity, geocodeVenue, tripCountries } from '../../src/lib/venueGeocoding';

const NIGERIA = { center: [3.39, 6.45], text: 'Lagos' };
const PORTUGAL = { center: [-8.67, 37.1], text: 'Lagos' };

function mapbox(handler: (url: URL) => unknown[] | number) {
  const mock = vi.fn(async (input: string) => {
    const r = handler(new URL(input));
    return typeof r === 'number' ? { ok: false, status: r } : { ok: true, status: 200, json: async () => ({ features: r }) };
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

beforeEach(() => vi.stubEnv('VITE_MAPBOX_TOKEN', 'tok'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('geocodeCity', () => {
  it("prefers a city of that name in the trip's countries", async () => {
    mapbox((u) => (u.searchParams.get('country') === 'pt' ? [PORTUGAL] : [NIGERIA]));
    expect(await geocodeCity('Lagos', ['pt'])).toEqual({ lat: 37.1, lng: -8.67 });
  });

  it('looks elsewhere when those countries only have a similar name', async () => {
    mapbox((u) =>
      u.searchParams.has('country')
        ? [{ center: [12.3, 53.6], text: 'Krakow am See' }]
        : [{ center: [19.94, 50.06], text: 'Kraków' }],
    );
    expect(await geocodeCity('Krakow', ['de'])).toEqual({ lat: 50.06, lng: 19.94 });
  });
});

it('reads the country codes of the start and end of a trip', async () => {
  mapbox((u) => [
    { center: [0, 0], text: 'x', context: [{ id: 'country.1', short_code: u.pathname.includes('Berlin') ? 'de' : 'pl' }] },
  ]);
  expect(await tripCountries(['Berlin, Germany', 'Krakow, Poland', 'Berlin, Germany', null])).toEqual(['de', 'pl']);
});

describe('findVenue', () => {
  const near = { lat: 38.72, lng: -9.14 };
  const venue = (name: string) => ({ geometry: { coordinates: [-9.13, 38.71] }, properties: { name } });

  it('uses Search Box and rejects a place with another name', async () => {
    const mock = mapbox(() => [venue('Rua do Bolo')]);
    expect(await findVenue('Confeitaria Nacional', near)).toBeUndefined();
    expect(String(mock.mock.calls[0][0])).toContain('/search/searchbox/v1/forward');
    mapbox(() => [venue('Confeitaria Nacional')]);
    expect(await findVenue('Confeitaria Nacional', near)).toEqual({ lat: 38.71, lng: -9.13 });
  });

  it("asks for the local name when Mapbox's first answer has another one", async () => {
    const milan = { lat: 45.464, lng: 9.189, country: 'it' };
    const at = (name: string, lng: number) => ({ geometry: { coordinates: [lng, 45.47] }, properties: { name } });
    const mock = mapbox((u) => [at(u.searchParams.get('language') === 'it' ? 'Castello Sforzesco' : 'Sforza Castle', 9.179), at('castello sforzesco', 9.14)]);
    expect(await findVenue('Castello Sforzesco', milan)).toEqual({ lat: 45.47, lng: 9.179 });
    expect(mock).toHaveBeenCalledTimes(2);
    await findVenue('Sforza Castle', milan);
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it('waits and retries once when Mapbox is busy', async () => {
    vi.useFakeTimers();
    let calls = 0;
    mapbox(() => (++calls === 1 ? 429 : [venue('Confeitaria Nacional')]));
    const found = findVenue('Confeitaria Nacional', near);
    await vi.runAllTimersAsync();
    expect(await found).toEqual({ lat: 38.71, lng: -9.13 });
  });
});

it('geocodeVenue gives nothing when the city is unknown, not a guess elsewhere', async () => {
  const mock = mapbox(() => []);
  expect(await geocodeVenue('Central Café', 'Nowhereville')).toBeUndefined();
  expect(mock).toHaveBeenCalledTimes(1);
});
