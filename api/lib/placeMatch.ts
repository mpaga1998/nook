/**
 * Decides whether a Mapbox Search Box result is the place that was asked for.
 * No imports and no server code: the trip map in the browser uses it too.
 */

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
    feature_type?: string;
    poi_category_ids?: string[];
    name?: string;
    name_preferred?: string;
    name_local?: Record<string, string>;
  };
}

/** Words that say what a place is, not which one it is. */
const GENERIC = new Set(
  ('the and of in at by del della delle dei di da do dos das de la le les el los las il lo al a e y et du des ' +
    'bar cafe caffe coffee restaurant restaurante ristorante trattoria osteria pizzeria taqueria panaderia bakery ' +
    'hotel hostel museum museo museu musee church market mercado mercato beach praia playa park parque parc airport aeroporto aeropuerto').split(' '),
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
export function keyWords(name: string): string[] {
  const all = words(name);
  const distinct = all.filter((w) => !GENERIC.has(w));
  return distinct.length > 0 ? distinct : all;
}

/** The same word, or a long one spelled a letter apart: "Lovrijenac" and "Lovrjenac". */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  if (short.length < 7 || long.length - short.length > 1) return false;
  let i = 0;
  while (long[i] === short[i] && i < short.length) i++;
  return long.slice(i + 1) === short.slice(long.length === short.length ? i + 1 : i);
}

/** 0 to 1: how much of `wanted` is in `candidate`, less a little for extra words. */
export function nameMatch(wanted: string, candidate: string): number {
  const want = keyWords(wanted);
  const have = words(candidate);
  if (want.length === 0 || have.length === 0) return 0;
  const found = want.filter((w) => have.some((h) => sameWord(w, h))).length;
  const extra = keyWords(candidate).filter((w) => !want.some((x) => sameWord(w, x))).length;
  return found / want.length - Math.min(0.2, extra * 0.04);
}

export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const isAirport = (name: string) => /\bairport\b/i.test(name);
const pointOf = (f: SearchFeature): LatLng | undefined =>
  f.geometry?.coordinates && { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };

/** How well any of a result's names fits. */
function matchOf(name: string, f: SearchFeature): number {
  const p = f.properties ?? {};
  const names = [p.name, p.name_preferred, ...Object.values(p.name_local ?? {})];
  return Math.max(0, ...names.filter((n): n is string => typeof n === 'string').map((n) => nameMatch(name, n)));
}

/** The best result whose name matches and that is near `near`, or null. */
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
    const score = comparable
      ? matchOf(name, f)
      : 1;
    if (score >= MIN_MATCH && score > (best?.score ?? 0)) best = { point, score };
  }
  return best?.point ?? null;
}

/** Within this distance Mapbox's own order says more than who is nearest: a shop can have branches. */
const CENTRE_KM = 5;
/** Further out than this it is a namesake: better no pin than a wrong one. */
const IN_TOWN_KM = 20;
const AIRPORT_KM = 60;
/** With words missing ("Duomo di Milano Rooftop Terraces") only a place close by is believable. */
const PARTIAL_KM = 3;
const FULL_MATCH = 0.9;
/** The real Santa Maria delle Grazie, listed as its dome, beats a church of that exact name in the next town. */
const LOST_PER_KM = 0.01;

/**
 * The result that is this place in this town. Stricter than pickBestMatch(),
 * because the planner says which town a place is in.
 */
export function pickInTown(name: string, features: SearchFeature[], town: LatLng): LatLng | null {
  const results = features.flatMap((f) => {
    const point = pointOf(f);
    return point ? [{ f, point, km: distanceKm(town, point), match: matchOf(name, f) }] : [];
  });
  const kinds = (f: SearchFeature) => f.properties?.poi_category_ids ?? [];

  if (isAirport(name)) {
    // Not the taxi or transfer firm named after it. "Lisbon Airport" is really called Humberto Delgado.
    const airports = results.filter(({ f, km }) => kinds(f).includes('airport') && km <= AIRPORT_KM);
    return (airports.find((a) => a.match >= MIN_MATCH) ?? airports[0])?.point ?? null;
  }
  // As in pickBestMatch(): names in another script can't be compared.
  if (!/\p{Script=Latin}/u.test(name)) return results.find((r) => r.km <= IN_TOWN_KM)?.point ?? null;

  const [first] = results;
  if (first && first.match === 1) {
    // A monastery can be a day trip away. A restaurant that far is another one.
    const food = kinds(first.f).some((k) => /food|restaurant|cafe|bar|nightlife/.test(k));
    if (first.km <= CENTRE_KM || (!food && first.km <= MAX_KM_FROM_CITY && !results.some((r) => r !== first && r.km <= IN_TOWN_KM && r.match >= FULL_MATCH))) return first.point;
  }
  let best: { point: LatLng; score: number } | null = null;
  for (const { f, point, km, match } of results) {
    // "Via San Giovanni" isn't Como San Giovanni: a street or village needs its full name.
    const place = !/^(street|address|block|locality|neighborhood)$/.test(f.properties?.feature_type ?? '');
    if (match < FULL_MATCH && (!place || match < MIN_MATCH || km > PARTIAL_KM)) continue;
    if (km > IN_TOWN_KM) continue;
    const score = match - km * LOST_PER_KM;
    if (score > (best?.score ?? 0)) best = { point, score };
  }
  return best?.point ?? null;
}
