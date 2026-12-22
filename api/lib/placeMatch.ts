/**
 * Decides whether a Mapbox Search Box result is the place that was asked for.
 * No imports and no server code: the trip map in the browser uses it too.
 */

/** Far enough for day trips and islands, near enough to rule out a namesake. */
const MAX_KM_FROM_CITY = 150;
const MIN_MATCH = 0.5;
/** A street or village only counts under its own full name: "Via San Giovanni" isn't Como San Giovanni. */
const MIN_MATCH_ADDRESS = 0.9;
/** The real Santa Maria delle Grazie, listed as its dome, beats a church of that exact name in the next town. */
const LOST_PER_KM = 0.01;
const MOST_LOST = 0.3;

export interface LatLng {
  lat: number;
  lng: number;
}

export interface SearchFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    feature_type?: string;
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

export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The best result whose name matches and that is within `maxKm` of `near`, or null. */
export function pickBestMatch(name: string, features: SearchFeature[], near?: LatLng, maxKm = MAX_KM_FROM_CITY): LatLng | null {
  // Mapbox answers "清水寺" with "Kiyomizu-dera Temple", so names in another
  // script can't be compared. Trust the top result, but only near a known city.
  const comparable = /\p{Script=Latin}/u.test(name);
  if (!comparable && !near) return null;

  let best: { point: LatLng; score: number } | null = null;
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!coords) continue;
    const point = { lat: coords[1], lng: coords[0] };
    const km = near ? distanceKm(near, point) : 0;
    if (km > maxKm) continue;
    const p = f.properties ?? {};
    const names = [p.name, p.name_preferred, ...Object.values(p.name_local ?? {})];
    const match = comparable
      ? Math.max(0, ...names.filter((n): n is string => typeof n === 'string').map((n) => nameMatch(name, n)))
      : 1;
    if (match < (/^(street|address|block|locality|neighborhood)$/.test(p.feature_type ?? '') ? MIN_MATCH_ADDRESS : MIN_MATCH)) continue;
    const score = match - Math.min(MOST_LOST, km * LOST_PER_KM);
    if (score > (best?.score ?? 0)) best = { point, score };
  }
  return best?.point ?? null;
}
