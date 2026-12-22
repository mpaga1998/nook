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

interface Found extends LatLng {
  /** 1 when Mapbox matched every word. */
  relevance: number;
}

async function lookUp(city: string, token: string, country?: string, near?: LatLng): Promise<Found[]> {
  // Asked for a town it doesn't know ("Aït Benhaddou, Morocco"), Mapbox answers with the country itself.
  const types = city.includes(',') ? TYPES : `${TYPES},country`;
  const params = new URLSearchParams({
    access_token: token,
    limit: near ? '10' : '1',
    // Without autocomplete=false, "Porto" finds Portugal and "Roma" finds Romania.
    autocomplete: 'false',
    types,
  });
  if (country) params.set('country', country.toLowerCase());
  if (near) params.set('proximity', `${near.lng},${near.lat}`);
  const res = await fetch(
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(city)}.json?${params}`,
    { signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  if (!res.ok) {
    logger.warn({ status: res.status }, 'GEOCODE_CITY: Mapbox refused the request');
    return [];
  }
  const json = (await res.json()) as { features?: { relevance?: number; geometry?: { coordinates?: [number, number] } }[] };
  return (json.features ?? []).flatMap(({ relevance = 0, geometry }) =>
    geometry?.coordinates ? [{ lat: geometry.coordinates[1], lng: geometry.coordinates[0], relevance }] : []);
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

  // "city3:" because older entries can be the middle of the country instead of the town.
  const cacheKey = `city3:${city}`;
  const cached = await getCachedGeocode(cacheKey);
  if (cached) return townCentre(cached);

  try {
    const country = inferCountry(city).iso2;
    // "Atlanta, Georgia" reads as the country Georgia, so search everywhere when nothing is found.
    const point = (country && (await lookUp(city, token, country))[0]) || (await lookUp(city, token))[0];
    // Fire-and-forget cache write.
    if (point) void setCachedGeocode(cacheKey, point.lat, point.lng);
    return point ? townCentre({ lat: point.lat, lng: point.lng }) : null;
  } catch {
    return null;
  }
}

/**
 * Every town with exactly this name, best match first, preferring those near `near`.
 * Mapbox also answers with lookalikes ("Lira" for "Fira"): those are left out.
 */
export async function townsNamed(city: string, near: LatLng): Promise<LatLng[]> {
  const token = process.env.MAPBOX_TOKEN;
  if (!token || !city.trim()) return [];
  try {
    const country = inferCountry(city).iso2;
    const inCountry = country ? (await lookUp(city, token, country, near)).filter((p) => p.relevance === 1) : [];
    // "Savannah, Georgia" reads as the country Georgia.
    const found = inCountry.length > 0 ? inCountry : (await lookUp(city, token, undefined, near)).filter((p) => p.relevance === 1);
    return found.map(({ lat, lng }) => townCentre({ lat, lng }));
  } catch {
    return [];
  }
}
