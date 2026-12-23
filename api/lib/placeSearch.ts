/**
 * Find a named place (restaurant, sight, bar, neighbourhood) on the map.
 *
 * Uses Mapbox Search Box, because Mapbox took restaurants, sights and other
 * points of interest out of Geocoding v5: that API still answers for "Bar
 * Basso", but with a street or town that sounds similar. Search Box can also
 * answer with a nearby place of the same kind when it doesn't know the name,
 * so a result only counts when its name matches and it is near the right city.
 *
 * Results are not cached: Mapbox allows only temporary use of Search Box data.
 */

import { logger } from './log.js';
import { pickBestMatch, pickInTown, type LatLng, type SearchFeature } from './placeMatch.js';

const TIMEOUT_MS = 3000;

/** MAPBOX_TOKEN is missing, deleted, or not allowed to be used from a server. */
export class MapboxTokenError extends Error {
  constructor(status?: number) {
    super(
      status
        ? `Mapbox refused MAPBOX_TOKEN (${status}). It must be a token without URL restrictions.`
        : 'MAPBOX_TOKEN is not set',
    );
    this.name = 'MapboxTokenError';
  }
}

/** What Mapbox answers, or null when it doesn't. */
async function search(q: string, near?: LatLng): Promise<SearchFeature[] | null> {
  const token = process.env.MAPBOX_TOKEN;
  if (!token) throw new MapboxTokenError();
  const params = new URLSearchParams({ q, access_token: token, limit: '5' });
  if (near) params.set('proximity', `${near.lng},${near.lat}`);
  try {
    const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) throw new MapboxTokenError(res.status);
    if (!res.ok) {
      logger.warn({ status: res.status }, 'PLACE_SEARCH: Mapbox refused the request');
      return null;
    }
    return ((await res.json()) as { features?: SearchFeature[] }).features ?? [];
  } catch (err) {
    if (err instanceof MapboxTokenError) throw err;
    logger.warn({ err: err instanceof Error ? err.message : err }, 'PLACE_SEARCH: request failed');
    return null;
  }
}

/** Null when the place isn't found. Throws MapboxTokenError, because then no place would ever be found. */
export async function searchPlace(name: string, near?: LatLng): Promise<LatLng | null> {
  const q = name.trim().slice(0, 200);
  return q ? pickBestMatch(q, (await search(q, near)) ?? [], near) : null;
}

/** Where it is in this town, or null when that isn't clear. */
export async function findInTown(name: string, town: LatLng): Promise<LatLng | null> {
  const q = name.trim().slice(0, 200);
  return q ? pickInTown(q, (await search(q, town)) ?? [], town) : null;
}

/** False only when Mapbox answered and has no such place in this town. */
export async function isInTown(name: string, town: LatLng): Promise<boolean> {
  const q = name.trim().slice(0, 200);
  try {
    const features = await search(q, town);
    return !features || pickInTown(q, features, town) !== null;
  } catch {
    return true;
  }
}
