import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api/lib/log.js', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));

import { nameMatch, pickBestMatch, type SearchFeature } from '../../api/lib/placeMatch.js';
import { MapboxTokenError, searchPlace } from '../../api/lib/placeSearch.js';

const MILAN = { lat: 45.464, lng: 9.19 };

function feature(name: string, lat: number, lng: number, extra: SearchFeature['properties'] = {}): SearchFeature {
  return { geometry: { coordinates: [lng, lat] }, properties: { name, ...extra } };
}

describe('nameMatch', () => {
  it('ignores accents, case and small additions', () => {
    expect(nameMatch('Café Santiago', 'CAFE SANTIAGO F')).toBeGreaterThan(0.9);
    expect(nameMatch('Time Out Market', 'Time Out Market Lisboa')).toBeGreaterThan(0.9);
  });

  it('does not match on the kind of place alone', () => {
    expect(nameMatch('Café Santiago', 'Café Luso')).toBeLessThan(0.5);
    expect(nameMatch('Bar Basso', 'Bar Brera')).toBeLessThan(0.5);
  });
});

describe('pickBestMatch', () => {
  it('returns null when Mapbox only offers other places nearby', () => {
    const features = [feature('Bar Brera', 45.472, 9.187), feature('Terrazza Aperol', 45.465, 9.19)];
    expect(pickBestMatch('Bar Xyzzy', features, MILAN)).toBeNull();
  });

  it('skips a namesake in another city', () => {
    const features = [feature('Pujol', 41.898, 1.318), feature('Pujol', 19.4324, -99.1948)];
    expect(pickBestMatch('Pujol', features, { lat: 19.43, lng: -99.13 })).toEqual({ lat: 19.4324, lng: -99.1948 });
  });

  it('prefers the exact name over one that only contains it', () => {
    const features = [
      feature('Stasher Luggage Storage - Senhora do Monte', 38.7226, -9.1332),
      feature('Senhora do Monte', 38.7189, -9.1328),
    ];
    expect(pickBestMatch('Senhora do Monte', features)).toEqual({ lat: 38.7189, lng: -9.1328 });
  });

  it('prefers the place in town over its namesake in the next one', () => {
    const features = [feature('Santa Maria delle Grazie', 45.5917, 9.2849), feature('Cupola di Santa Maria delle Grazie', 45.466, 9.1714)];
    expect(pickBestMatch('Santa Maria delle Grazie', features, MILAN)).toEqual({ lat: 45.466, lng: 9.1714 });
  });

  it('takes a street or village only under its full name, and nothing past the limit', () => {
    const como = { lat: 45.8117, lng: 9.0796 };
    const village = feature('San Giovanni', 46.0849, 9.1393, { feature_type: 'locality' });
    const street = feature('Via San Giovanni da Meda', 45.7954, 9.065, { feature_type: 'street' });
    expect(pickBestMatch('Como San Giovanni', [village, street], como)).toBeNull();
    expect(pickBestMatch('Brera', [feature('Brera', 45.472, 9.187, { feature_type: 'neighborhood' })], MILAN)).not.toBeNull();
    const albiate = feature('Il solito posto', 45.657, 9.2577);
    expect(pickBestMatch('Il Solito Posto', [albiate], como)).not.toBeNull();
    expect(pickBestMatch('Il Solito Posto', [albiate], como, 20)).toBeNull();
  });

  it('matches the local name when the main one is translated', () => {
    const castle = feature('Chapultepec Castle', 19.4205, -99.1819, { name_local: { es: 'Castillo de Chapultepec' } });
    expect(pickBestMatch('Castillo de Chapultepec', [castle])).toEqual({ lat: 19.4205, lng: -99.1819 });
  });

  it('trusts the top result for another script, but only near a known city', () => {
    const temple = feature('Kiyomizu-dera Temple', 34.9948, 135.785);
    expect(pickBestMatch('清水寺', [temple], { lat: 35.01, lng: 135.77 })).toEqual({ lat: 34.9948, lng: 135.785 });
    expect(pickBestMatch('清水寺', [temple])).toBeNull();
  });
});

describe('searchPlace', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('asks Search Box near the city', async () => {
    vi.stubEnv('MAPBOX_TOKEN', 'tok');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ features: [feature('Bar Basso', 45.4768, 9.2175)] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await searchPlace('Bar Basso', MILAN)).toEqual({ lat: 45.4768, lng: 9.2175 });
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe('/search/searchbox/v1/forward');
    expect(url.searchParams.get('proximity')).toBe('9.19,45.464');
  });

  it('throws when the token is missing or refused, so it is not mistaken for "no places"', async () => {
    vi.stubEnv('MAPBOX_TOKEN', '');
    await expect(searchPlace('Bar Basso')).rejects.toThrow(MapboxTokenError);
    vi.stubEnv('MAPBOX_TOKEN', 'tok');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await expect(searchPlace('Bar Basso')).rejects.toThrow(/URL restrictions/);
  });

  it('returns null when Mapbox is busy or unreachable', async () => {
    vi.stubEnv('MAPBOX_TOKEN', 'tok');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    expect(await searchPlace('Bar Basso')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await searchPlace('Bar Basso')).toBeNull();
  });
});
