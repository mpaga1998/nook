/**
 * Do towns and venues land in the right spot? Uses the real Mapbox, no model
 * and no database. Run with `npm run eval:places`; needs VITE_MAPBOX_TOKEN.
 */
import 'dotenv/config';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// The shared cache is production data: never read or fill it from here.
vi.mock('../../api/lib/geocodeCache.js', () => ({
  getCachedGeocode: async () => null,
  setCachedGeocode: async () => {},
}));

import { geocodeCity } from '../../api/lib/geocodeCity.js';
import { findVenue, geocodeCity as geocodeTripCity, tripCountries } from '../../src/lib/venueGeocoding';

type Point = { lat: number; lng: number };

function km(a: Point, b: Point): number {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  return Math.hypot(x, b.lat - a.lat) * 111.2;
}

beforeAll(() => {
  process.env.MAPBOX_TOKEN ||= process.env.VITE_MAPBOX_TOKEN;
  vi.stubEnv('VITE_MAPBOX_TOKEN', process.env.VITE_MAPBOX_TOKEN ?? '');
});

/** [name as the planner gets it, latitude, longitude, how far off is still fine (km)] */
const TOWNS: [string, number, number, number][] = [
  ['Lagos, Portugal', 37.102, -8.673, 15],
  ['Lagos, Faro, Portugal', 37.102, -8.673, 15],
  ['Hoi An, Vietnam', 15.88, 108.33, 15],
  ['Hvar, Croatia', 43.172, 16.443, 15],
  ['Korčula, Croatia', 42.962, 17.136, 15],
  ['Split, Croatia', 43.508, 16.44, 10],
  ['Krakow, Poland', 50.062, 19.94, 10],
  ['Porto, Portugal', 41.149, -8.611, 10],
  ['Milano, Milan, Italy', 45.464, 9.19, 10],
  ['Sevilla, Seville, Spain', 37.389, -5.984, 10],
  ['София, Sofia Capital, Bulgaria', 42.698, 23.322, 10],
  ['Mumbai, Maharashtra, India', 19.076, 72.878, 30],
  ['Belgrade, Serbia', 44.817, 20.457, 10],
  ['Oaxaca, Mexico', 17.06, -96.725, 15],
  ['Kos, Greece', 36.893, 27.288, 10],
  ['Tbilisi, Georgia', 41.693, 44.801, 10],
  ['Atlanta, Georgia', 33.749, -84.388, 15],
  ['Milan', 45.464, 9.19, 10],
];

describe('towns, as the planner looks them up', () => {
  it.each(TOWNS)('%s', async (name, lat, lng, maxKm) => {
    const point = await geocodeCity(name);
    expect(point, 'not found').not.toBeNull();
    expect(km(point!, { lat, lng })).toBeLessThan(maxKm);
  });
});

/** [trip start and end, city in the link, venue, latitude, longitude] */
const VENUES: [string[], string, string, number, number][] = [
  [['Lisbon, Portugal', 'Porto, Portugal'], 'Lagos', 'Ponta da Piedade', 37.081, -8.669],
  [['Lisbon, Portugal', 'Porto, Portugal'], 'Seville', 'Real Alcázar', 37.383, -5.99],
  [['Lisbon, Portugal', 'Porto, Portugal'], 'Lisbon', 'Confeitaria Nacional', 38.7137, -9.1383],
  [['Berlin, Germany', 'Krakow, Poland'], 'Kraków', 'Wawel Castle', 50.054, 19.935],
  [['Berlin, Germany', 'Krakow, Poland'], 'Berlin', 'Topography of Terror', 52.5065, 13.3835],
  [['Hanoi, Vietnam', 'Ho Chi Minh City, Vietnam'], 'Hoi An', 'Japanese Covered Bridge', 15.877, 108.326],
  [['Split, Croatia', 'Dubrovnik, Croatia'], 'Hvar', 'Fortica Fortress', 43.175, 16.443],
  [['Sofia, Bulgaria', 'Sofia, Bulgaria'], 'Sofia', 'Rila Monastery', 42.133, 23.34],
  [['Milan, Italy', 'Milan, Italy'], 'Como', 'Villa Olmo', 45.819, 9.066],
];

describe('venues, as the trip map looks them up', () => {
  it.each(VENUES)('%j %s: %s', async (ends, city, venue, lat, lng) => {
    const center = await geocodeTripCity(city, await tripCountries(ends));
    expect(center, 'city not found').toBeDefined();
    const point = await findVenue(venue, center);
    expect(point, 'venue not found').toBeDefined();
    expect(km(point!, { lat, lng })).toBeLessThan(2);
  });
});

describe('sights the planner is given', () => {
  it.each(['Split, Croatia', 'Sofia, Bulgaria'])('%s has some', async (city) => {
    const { fetchPlacesContext } = await import('../../api/lib/placesContext.js');
    const { byLocation } = await fetchPlacesContext(city, city);
    expect(byLocation[0]?.attractions.length).toBeGreaterThan(3);
  });
});
