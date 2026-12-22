/** Coordinates of a city, area or country. Venues go through placeSearch.ts instead. */

import { logger } from './log.js';
import { getCachedGeocode, setCachedGeocode } from './geocodeCache.js';
import { townCentre } from './townCentres.js';
import { inferCountry } from './travelContext.js';

const TIMEOUT_MS = 3000;

export interface LatLng {
  lat: number;
  lng: number;
}

const TYPES = 'place,locality,neighborhood,district,region';

async function lookUp(city: string, token: string, country?: string): Promise<LatLng | null> {
  // Asked for "Atlanta, Georgia" inside Georgia, Mapbox answers with the country itself.
  const types = country && city.includes(',') ? TYPES : `${TYPES},country`;
  const params = new URLSearchParams({
    access_token: token,
    limit: '1',
    // Without autocomplete=false, "Porto" finds Portugal and "Roma" finds Romania.
    autocomplete: 'false',
    types,
  });
  if (country) params.set('country', country.toLowerCase());
  const res = await fetch(
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(city)}.json?${params}`,
    { signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  if (!res.ok) {
    logger.warn({ status: res.status }, 'GEOCODE_CITY: Mapbox refused the request');
    return null;
  }
  const json = (await res.json()) as { features?: { geometry?: { coordinates?: [number, number] } }[] };
  const coords = json.features?.[0]?.geometry?.coordinates;
  return coords ? { lat: coords[1], lng: coords[0] } : null;
}

/**
 * Null when the place isn't found or Mapbox can't be reached.
 *
 * Give the country when you know it ("Lagos, Portugal"): the search then stays
 * in that country, so it can't answer with the Lagos in Nigeria.
 */
export async function geocodeCity(city: string): Promise<LatLng | null> {
  const token = process.env.MAPBOX_TOKEN;
  if (!token || !city.trim()) return null;

  // "city2:" because entries under older keys were looked up without the country.
  const cacheKey = `city2:${city}`;
  const cached = await getCachedGeocode(cacheKey);
  if (cached) return townCentre(cached);

  try {
    const country = inferCountry(city).iso2;
    // "Atlanta, Georgia" reads as the country Georgia, so search everywhere when nothing is found.
    const point = (country && (await lookUp(city, token, country))) || (await lookUp(city, token));
    // Fire-and-forget cache write.
    if (point) void setCachedGeocode(cacheKey, point.lat, point.lng);
    return point && townCentre(point);
  } catch {
    return null;
  }
}
