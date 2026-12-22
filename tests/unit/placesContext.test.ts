import { afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.MAPBOX_TOKEN = 'test'; });
vi.mock('../../api/lib/geocodeCity', () => ({ geocodeCity: async () => ({ lat: 34.03, lng: -5.0 }) }));

import { fetchPlacesContext } from '../../api/lib/placesContext';

afterEach(() => vi.unstubAllGlobals());

describe('fetchPlacesContext', () => {
  it('drops places too far from the town', async () => {
    const place = (name: string, lng: number, lat: number) => ({ geometry: { coordinates: [lng, lat] }, properties: { name } });
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
      features: [place('Café Clock', -4.98, 34.06), place('Real Bar Madrid', -5.31, 35.89)],
    })));
    const { byLocation } = await fetchPlacesContext('Fes, Morocco', 'Fes, Morocco');
    expect(byLocation).toHaveLength(1);
    expect(byLocation[0].restaurants.map((p) => p.name)).toEqual(['Café Clock']);
    expect(byLocation[0].cafes.map((p) => p.name)).toEqual(['Café Clock']);
  });
});
