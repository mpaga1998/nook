/**
 * B1: Mapbox Places API integration for itinerary grounding.
 *
 * Before calling OpenAI, we fetch real nearby restaurants and
 * cafés for each trip location via the Mapbox Geocoding + Search Box
 * APIs. These verified results are injected into the prompt so the model
 * cites real venues instead of hallucinating plausible-sounding ones.
 *
 * Server calls use MAPBOX_TOKEN, a token with no URL restriction. The browser
 * token (VITE_MAPBOX_TOKEN) is locked to the app's domains, and Mapbox checks
 * that against the Referer header, which server-side fetches don't send.
 *
 * All network calls are best-effort: any fetch failure silently omits that
 * location from the context so generation still proceeds.
 */

import { logger } from './log.js';
import { geocodeCity } from './geocodeCity.js';
import { distanceKm } from './placeMatch.js';

const MAPBOX_TOKEN = process.env.MAPBOX_TOKEN ?? '';

/** How long to wait for a single Mapbox request before giving up. */
const FETCH_TIMEOUT_MS = 2000;

/** Max POI results to fetch per category per location. */
const RESULTS_PER_CATEGORY = 8;

/**
 * Mapbox answers with the nearest places it knows, however far away: for Fes in
 * Morocco that was eight restaurants in Ceuta, 200 km north.
 */
const MAX_KM_FROM_TOWN = 25;

export interface NearbyPlace {
  name: string;
  category: string;
  address: string;
}

export interface LocationPlaces {
  location: string;
  restaurants: NearbyPlace[];
  cafes: NearbyPlace[];
}

export interface PlacesContext {
  byLocation: LocationPlaces[];
  /** Geocoded coordinates for each location — shared with communityPins to avoid double geocoding. */
  geocodedCoords: Map<string, { lat: number; lng: number }>;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Fetch nearby POIs of a given Mapbox category around a lat/lng.
 * Uses the Mapbox Search Box category endpoint (v1).
 */
async function fetchNearbyCategory(
  category: string,
  lat: number,
  lng: number
): Promise<NearbyPlace[]> {
  if (!MAPBOX_TOKEN) return [];
  try {
    const url =
      `https://api.mapbox.com/search/searchbox/v1/category/${encodeURIComponent(category)}` +
      `?access_token=${MAPBOX_TOKEN}` +
      `&proximity=${lng},${lat}` +
      `&limit=${RESULTS_PER_CATEGORY}`;

    const res = await fetchWithTimeout(url, FETCH_TIMEOUT_MS);
    if (!res.ok) return [];

    const data = await res.json() as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          name?: string;
          poi_category?: string[];
          full_address?: string;
          address?: string;
          place_formatted?: string;
        };
      }>;
    };

    return (data.features ?? [])
      .filter((f) => {
        const at = f.geometry?.coordinates;
        return f.properties?.name && at && distanceKm({ lat, lng }, { lat: at[1], lng: at[0] }) <= MAX_KM_FROM_TOWN;
      })
      .map((f) => {
        const p = f.properties!;
        return {
          name: p.name ?? '',
          category: p.poi_category?.[0] ?? category,
          address: p.full_address ?? p.address ?? p.place_formatted ?? '',
        };
      });
  } catch {
    return [];
  }
}

/** fetch() with a hard timeout that resolves to a 408-like rejection on expiry. */
async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res;
  } finally {
    clearTimeout(id);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * For each unique location in the trip (arrival, stops, departure), fetch
 * verified nearby restaurants and cafés via Mapbox.
 *
 * Locations are de-duplicated so a trip that starts and ends in the same city
 * only fires one geocode + search round-trip.
 *
 * All requests for a single location's two categories run in parallel;
 * all locations run in parallel too (usually 1–3 locations per trip).
 */
export async function fetchPlacesContext(
  arrivalLocation: string,
  departureLocation: string,
  stops?: string[]
): Promise<PlacesContext> {
  if (!MAPBOX_TOKEN) {
    logger.warn('PLACES: No Mapbox token — skipping places fetch');
    return { byLocation: [], geocodedCoords: new Map() };
  }

  // De-duplicate locations (case-insensitive first-segment comparison)
  const seen = new Set<string>();
  const uniqueLocations: string[] = [];
  for (const loc of [arrivalLocation, ...(stops ?? []), departureLocation]) {
    const key = loc.split(',')[0].trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueLocations.push(loc);
    }
  }

  const geocodedCoords = new Map<string, { lat: number; lng: number }>();

  const results = await Promise.all(
    uniqueLocations.map(async (location): Promise<LocationPlaces | null> => {
      const coords = await geocodeCity(location);
      if (!coords) return null;

      geocodedCoords.set(location, coords);

      // No sights: Mapbox lists the ones nearest the centre, and with that list the
      // model recommended kiosks and tour offices and skipped the famous places.
      const [restaurants, cafes] = await Promise.all([
        fetchNearbyCategory('restaurant', coords.lat, coords.lng),
        fetchNearbyCategory('cafe', coords.lat, coords.lng),
      ]);

      return { location, restaurants, cafes };
    })
  );

  return {
    byLocation: results.filter((r): r is LocationPlaces => r !== null),
    geocodedCoords,
  };
}

/**
 * Render the places context as a prompt-ready markdown block.
 * Returns empty string if context is empty or Mapbox had no results.
 */
export function renderPlacesContext(ctx: PlacesContext): string {
  if (!ctx.byLocation.length) return '';

  const sections: string[] = [];

  for (const loc of ctx.byLocation) {
    const cityName = loc.location.split(',')[0].trim();
    const hasAny = loc.restaurants.length || loc.cafes.length;
    if (!hasAny) continue;

    const lines: string[] = [
      `**📍 Verified nearby options for ${cityName} — use these; do not invent others:**`,
    ];

    if (loc.restaurants.length) {
      lines.push('- *Restaurants:*');
      for (const p of loc.restaurants) {
        lines.push(`  - ${p.name}${p.address ? ` (${p.address})` : ''}`);
      }
    }
    if (loc.cafes.length) {
      lines.push('- *Cafés:*');
      for (const p of loc.cafes) {
        lines.push(`  - ${p.name}${p.address ? ` (${p.address})` : ''}`);
      }
    }

    sections.push(lines.join('\n'));
  }

  if (!sections.length) return '';

  return (
    sections.join('\n\n') +
    '\n\n> When suggesting restaurants or attractions, prefer names from the lists above. You may supplement with other real, well-known venues, but never fabricate venue names.\n'
  );
}
