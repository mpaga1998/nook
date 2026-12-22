/** Finds where the towns in a plan are. */
import { townsNamed } from './geocodeCity.js';
import { distanceKm, type LatLng } from './placeMatch.js';
import { townOf, type Positions } from './tripChecks.js';
import type { TripInput } from './types.js';

/** Of several towns with one name, only one this close to a town of the trip counts. */
const CLOSE_KM = 100;
/** The only town with its name can be further, up to here. */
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

  /** Without a sure answer the town stays unknown, and the checks stay silent about it. */
  const find = async (town: string, near: LatLng) => {
    if (NOT_A_TOWN.test(town)) return;
    const away = (p: LatLng) => Math.min(...anchors.map((a) => distanceKm(a, p)));
    const found = (await Promise.all(countries.map((c) => townsNamed(`${townOf(town)}, ${c}`, near)))).flat();
    const best = found.find((p) => away(p) <= CLOSE_KM) ?? (found.length === 1 && away(found[0]) <= LOST_KM ? found[0] : undefined);
    if (best) at.set(town, best);
  };

  /** `towns`: those of one day, so that the ones we know say where to look for the others. */
  return async (towns: string[]): Promise<Positions> => {
    const fresh = towns.filter((t) => !asked.has(t));
    fresh.forEach((t) => asked.add(t));
    const near = towns.map((t) => at.get(t)).find((p) => p !== undefined) ?? anchors[0];
    if (near) await Promise.all(fresh.map((t) => find(t, near)));
    return at;
  };
}
