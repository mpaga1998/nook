/** Finds where the towns in a plan are. */
import { geocodeCity } from './geocodeCity.js';
import { distanceKm, type LatLng } from './placeMatch.js';
import { townOf, type Positions } from './tripChecks.js';
import type { TripInput } from './types.js';

/** A town further than this from the whole trip is a namesake. */
const LOST_KM = 600;
/** "Overnight train" is not a town. */
const NOT_A_TOWN = /\b(overnight|night|sleeper|on ?board)\b/i;

/**
 * Adds the towns it can place to `at`. `known` holds the towns of the request,
 * already looked up under the full text the user picked.
 */
export function townFinder(trip: TripInput, known: Map<string, LatLng> = new Map()) {
  const requested = [trip.arrival.location, ...(trip.stops ?? []), trip.departure.location];
  const countries = [...new Set(requested.map((r) => r.split(',').pop()!.trim()))];
  const at: Positions = new Map();
  for (const place of requested) {
    const point = known.get(place);
    if (point) at.set(townOf(place), point);
  }
  const anchors = [...at.values()];
  const asked = new Set(at.keys());

  const find = async (town: string) => {
    if (anchors.length === 0 || NOT_A_TOWN.test(town)) return;
    const away = (p: LatLng) => Math.min(...anchors.map((a) => distanceKm(a, p)));
    const found = await Promise.all(countries.map((c) => geocodeCity(`${townOf(town)}, ${c}`)));
    const best = found.filter((p) => p !== null).sort((a, b) => away(a) - away(b))[0];
    if (best && away(best) <= LOST_KM) at.set(town, best);
  };

  return async (towns: string[]): Promise<Positions> => {
    const fresh = towns.filter((t) => !asked.has(t));
    fresh.forEach((t) => asked.add(t));
    await Promise.all(fresh.map(find));
    return at;
  };
}
