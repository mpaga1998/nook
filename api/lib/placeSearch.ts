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

const TIMEOUT_MS = 3000;
/** Far enough for day trips and islands, near enough to rule out a namesake. */
const MAX_KM_FROM_CITY = 150;
const MIN_MATCH = 0.5;

export interface LatLng {
  lat: number;
  lng: number;
}

export interface SearchFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    name_preferred?: string;
    name_local?: Record<string, string>;
  };
}

/** Words that say what a place is, not which one it is. */
const GENERIC = new Set(
  ('the and of in at by del della delle dei di da do dos das de la le les el los las il lo al a e y et du des ' +
    'bar cafe caffe coffee restaurant restaurante ristorante trattoria osteria pizzeria taqueria panaderia bakery ' +
    'hotel hostel museum museo museu musee church market mercado mercato beach praia playa park parque parc').split(' '),
);

function words(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** The words that tell this place apart, or all of them when every word is generic ("Café de la Playa"). */
function keyWords(name: string): string[] {
  const all = words(name);
  const distinct = all.filter((w) => !GENERIC.has(w));
  return distinct.length > 0 ? distinct : all;
}

/** 0 to 1: how much of `wanted` is in `candidate`, less a little for extra words. */
export function nameMatch(wanted: string, candidate: string): number {
  const want = keyWords(wanted);
  const have = words(candidate);
  if (want.length === 0 || have.length === 0) return 0;
  const found = want.filter((w) => have.includes(w)).length;
  const extra = keyWords(candidate).filter((w) => !want.includes(w)).length;
  return found / want.length - Math.min(0.2, extra * 0.04);
}

function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The best result whose name matches and that is near `near`, or null. Exported for unit testing. */
export function pickBestMatch(name: string, features: SearchFeature[], near?: LatLng): LatLng | null {
  // Mapbox answers "清水寺" with "Kiyomizu-dera Temple", so names in another
  // script can't be compared. Trust the top result, but only near a known city.
  const comparable = /\p{Script=Latin}/u.test(name);
  if (!comparable && !near) return null;

  let best: { point: LatLng; score: number } | null = null;
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!coords) continue;
    const point = { lat: coords[1], lng: coords[0] };
    if (near && distanceKm(near, point) > MAX_KM_FROM_CITY) continue;
    const p = f.properties ?? {};
    const names = [p.name, p.name_preferred, ...Object.values(p.name_local ?? {})];
    const score = comparable
      ? Math.max(0, ...names.filter((n): n is string => typeof n === 'string').map((n) => nameMatch(name, n)))
      : 1;
    if (score >= MIN_MATCH && score > (best?.score ?? 0)) best = { point, score };
  }
  return best?.point ?? null;
}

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

/** Null when the place isn't found. Throws MapboxTokenError, because then no place would ever be found. */
export async function searchPlace(name: string, near?: LatLng): Promise<LatLng | null> {
  const token = process.env.MAPBOX_TOKEN;
  const q = name.trim().slice(0, 200);
  if (!q) return null;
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
    const json = (await res.json()) as { features?: SearchFeature[] };
    return pickBestMatch(q, json.features ?? [], near);
  } catch (err) {
    if (err instanceof MapboxTokenError) throw err;
    logger.warn({ err: err instanceof Error ? err.message : err }, 'PLACE_SEARCH: request failed');
    return null;
  }
}
