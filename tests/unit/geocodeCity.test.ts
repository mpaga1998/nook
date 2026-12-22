import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cache = vi.hoisted(() => ({ getCachedGeocode: vi.fn(async () => null), setCachedGeocode: vi.fn(async () => {}) }));
vi.mock('../../api/lib/geocodeCache.js', () => cache);

import { geocodeCity, townsNamed } from '../../api/lib/geocodeCity.js';

const answer = (coords?: [number, number]) => ({
  ok: true,
  json: async () => ({ features: coords ? [{ geometry: { coordinates: coords } }] : [] }),
});
const sent = (mock: ReturnType<typeof vi.fn>, call = 0) => new URL(mock.mock.calls[call][0] as string);

describe('geocodeCity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('MAPBOX_TOKEN', 'tok');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('keeps the whole name and searches inside its country', async () => {
    const fetchMock = vi.fn().mockResolvedValue(answer([-8.673, 37.102]));
    vi.stubGlobal('fetch', fetchMock);
    expect(await geocodeCity('Lagos, Portugal')).toEqual({ lat: 37.102, lng: -8.673 });
    expect(decodeURIComponent(sent(fetchMock).pathname)).toContain('/Lagos, Portugal.json');
    expect(sent(fetchMock).searchParams.get('country')).toBe('pt');
    expect(sent(fetchMock).searchParams.get('autocomplete')).toBe('false');
  });

  it('searches everywhere when the country reading was wrong ("Atlanta, Georgia")', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(answer()).mockResolvedValueOnce(answer([-84.39, 33.75]));
    vi.stubGlobal('fetch', fetchMock);
    expect(await geocodeCity('Atlanta, Georgia')).toEqual({ lat: 33.75, lng: -84.39 });
    expect(sent(fetchMock, 0).searchParams.get('country')).toBe('ge');
    // With country in the list, Mapbox answers with the middle of Georgia, or of Morocco for "Aït Benhaddou, Morocco".
    for (const call of [0, 1]) expect(sent(fetchMock, call).searchParams.get('types')?.split(',')).not.toContain('country');
    expect(sent(fetchMock, 1).searchParams.has('country')).toBe(false);
  });

  it('moves Hvar from the middle of the island to the town, also when it was cached', async () => {
    const town = { lat: 43.172, lng: 16.443 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer([16.656944, 43.151389])));
    expect(await geocodeCity('Hvar, Croatia')).toEqual(town);
    cache.getCachedGeocode.mockResolvedValueOnce({ lat: 43.151389, lng: 16.656944 } as never);
    expect(await geocodeCity('Hvar, Croatia')).toEqual(town);
  });

  it('finds the Puerto Escondido that travelers mean', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer([-99.0953, 19.5512])));
    expect(await geocodeCity('Puerto Escondido, Mexico')).toEqual({ lat: 15.8636, lng: -97.0721 });
  });

  it('returns null and caches nothing when Mapbox is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await geocodeCity('Hoi An, Vietnam')).toBeNull();
    expect(cache.setCachedGeocode).not.toHaveBeenCalled();
  });
});

describe('townsNamed', () => {
  it('leaves out lookalikes, and looks near the trip', async () => {
    vi.stubEnv('MAPBOX_TOKEN', 'tok');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ features: [
      { relevance: 1, geometry: { coordinates: [25.375, 37.047] } }, { relevance: 0.9375, geometry: { coordinates: [22.967, 36.643] } },
    ] }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await townsNamed('Plaka, Greece', { lat: 37.1, lng: 25.4 })).toEqual([{ lat: 37.047, lng: 25.375 }]);
    expect(sent(fetchMock).searchParams.get('proximity')).toBe('25.4,37.1');
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});
