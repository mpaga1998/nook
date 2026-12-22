/**
 * Finds a trip's cities and venues on the map, in the browser.
 *
 * Venues use Mapbox Search Box: Geocoding v5 no longer knows restaurants and
 * sights, and answers with a street or town that sounds similar. Cities use v5.
 * Mapbox allows only temporary use of these results, so don't store them.
 */

import { pickBestMatch, type LatLng, type SearchFeature } from '../../api/lib/placeMatch';
import { townCentre } from '../../api/lib/townCentres';

const RETRY_MS = 1100;
/** The planner names the town a place is in. Further out it is a namesake: better no pin than a wrong one. */
const IN_TOWN_KM = 20;
const AIRPORT_KM = 60;

/** What places are called where they are, by country code. */
const LANGUAGES: Record<string, string> = {
  it: 'it', fr: 'fr', be: 'fr', es: 'es', mx: 'es', pe: 'es', co: 'es', ar: 'es', cl: 'es', ec: 'es', bo: 'es', gt: 'es', cr: 'es',
  pt: 'pt', br: 'pt', de: 'de', at: 'de', ch: 'de', nl: 'nl', pl: 'pl', cz: 'cs', sk: 'sk', hu: 'hu', ro: 'ro', hr: 'hr', si: 'sl',
  rs: 'sr', ba: 'bs', bg: 'bg', gr: 'el', tr: 'tr', se: 'sv', no: 'no', dk: 'da', fi: 'fi', ee: 'et', lv: 'lv', lt: 'lt',
  jp: 'ja', kr: 'ko', th: 'th', vn: 'vi', id: 'id',
};

/** A town, with its country so that places in it can be found by their local name. */
export interface Town extends LatLng {
  country?: string;
}

interface CityFeature {
  center: [number, number];
  text: string;
  context?: { id: string; short_code?: string }[];
  properties?: { short_code?: string };
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

async function getFeatures<T>(url: string): Promise<T[]> {
  let res = await fetch(url);
  // Search Box allows 10 requests a second, and a long trip can go over that.
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, RETRY_MS));
    res = await fetch(url);
  }
  if (!res.ok) throw new Error(`Mapbox answered ${res.status}`);
  return ((await res.json()) as { features?: T[] }).features ?? [];
}

function searchCities(name: string, countries: string[]): Promise<CityFeature[]> {
  const params = new URLSearchParams({
    access_token: import.meta.env.VITE_MAPBOX_TOKEN,
    // Without autocomplete=false, "Porto" finds Portugal.
    autocomplete: 'false',
    // With neighborhood, "Hoi An" is the old town. Without it, a commune 600 km away comes first.
    types: 'place,locality,neighborhood,district,region,country',
    language: 'en',
    limit: '5',
  });
  if (countries.length > 0) params.set('country', countries.join(','));
  return getFeatures(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(name)}.json?${params}`);
}

const countryOf = (f?: CityFeature) =>
  (f?.context?.find((c) => c.id.startsWith('country'))?.short_code ?? f?.properties?.short_code)?.toLowerCase();

/** Country codes of the places a trip starts and ends, from names such as "Lisbon, Portugal". */
export async function tripCountries(locations: (string | null | undefined)[]): Promise<string[]> {
  if (!import.meta.env.VITE_MAPBOX_TOKEN) return [];
  const names = [...new Set(locations.filter((l): l is string => !!l?.trim()))];
  const codes = await Promise.all(
    names.map(async (name) => {
      const [f] = await searchCities(name, []).catch(() => []);
      return countryOf(f);
    }),
  );
  return [...new Set(codes.filter((c): c is string => /^[a-z]{2}$/i.test(c ?? '')))];
}

/**
 * Find a city that a trip only names ("Lagos"). A city of that name in one of
 * the trip's own countries wins over a bigger one elsewhere.
 */
export async function geocodeCity(city: string, countries: string[] = []): Promise<Town | undefined> {
  if (!city.trim() || !import.meta.env.VITE_MAPBOX_TOKEN) return undefined;
  const wanted = plain(city.split(',')[0]);
  const nearby = countries.length > 0 ? await searchCities(city, countries) : [];
  const hit = nearby.find((f) => plain(f.text) === wanted) ?? (await searchCities(city, []))[0];
  return hit && { ...townCentre({ lat: hit.center[1], lng: hit.center[0] }), country: countryOf(hit) };
}

/** Find a restaurant, sight or station near its town. Undefined when Mapbox doesn't know it. */
export async function findVenue(venue: string, near?: Town): Promise<LatLng | undefined> {
  const q = venue.trim().slice(0, 200);
  const token = import.meta.env.VITE_MAPBOX_TOKEN;
  if (!q || !token) return undefined;
  const search = (language?: string) => {
    const params = new URLSearchParams({ q, access_token: token, limit: '5' });
    if (near) params.set('proximity', `${near.lng},${near.lat}`);
    if (language) params.set('language', language);
    return getFeatures<SearchFeature>(`https://api.mapbox.com/search/searchbox/v1/forward?${params}`);
  };
  const maxKm = /\bairport\b/i.test(q) ? AIRPORT_KM : IN_TOWN_KM;
  const features = await search();
  const best = pickBestMatch(q, features, near, maxKm);
  // Mapbox puts "Castello Sforzesco" first but calls it "Sforza Castle", and a
  // namesake would win. Its local name settles it.
  const [lng, lat] = features[0]?.geometry?.coordinates ?? [];
  const local = LANGUAGES[near?.country ?? ''];
  if (!local || features.length === 0 || (best && best.lat === lat && best.lng === lng)) return best ?? undefined;
  return pickBestMatch(q, [...features, ...(await search(local))], near, maxKm) ?? undefined;
}

/** Look up the city, then the venue near it. Undefined when either can't be found. */
export async function geocodeVenue(venue: string, city?: string): Promise<LatLng | undefined> {
  try {
    const center = city ? await geocodeCity(city) : undefined;
    if (city && !center) return undefined;
    return await findVenue(venue, center);
  } catch (error) {
    console.error(`Could not look up "${venue}":`, error);
    return undefined;
  }
}

/**
 * Generate Google Maps URL from coordinates or venue name
 */
export function generateGoogleMapsURL(
  coordinates?: [number, number],
  venueName?: string
): string {
  if (coordinates) {
    const [lat, lng] = coordinates;
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }

  if (venueName) {
    return `https://www.google.com/maps/search/${encodeURIComponent(venueName)}`;
  }

  return '';
}

/**
 * Generate Apple Maps URL from coordinates or venue name
 */
export function generateAppleMapsURL(
  coordinates?: [number, number],
  venueName?: string
): string {
  if (coordinates) {
    const [lat, lng] = coordinates;
    return `https://maps.apple.com/?ll=${lat},${lng}&q=${encodeURIComponent(venueName || 'Location')}`;
  }

  if (venueName) {
    return `https://maps.apple.com/?q=${encodeURIComponent(venueName)}`;
  }

  return '';
}

/**
 * Returns true when the user is on iOS or Mac Safari — i.e., Apple Maps is preferred.
 */
function isAppleMapsPreferred(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iOS devices
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // macOS Safari (not wrapped in Chromium/Edge)
  if (
    navigator.platform?.startsWith('Mac') &&
    /Safari/.test(ua) &&
    !/Chrome|Chromium|Edg/.test(ua)
  ) return true;
  return false;
}

function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function openMapsUrl(url: string): void {
  // Always open in a new tab/window. On iOS, window.open with a custom scheme
  // (maps://) or Apple Maps URL causes iOS to hand off to the Maps app while
  // keeping the current page alive. Using window.location.href would navigate
  // away from the SPA, making it look like a redirect to the home page on return.
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Platform-aware venue open:
 * - iOS / Mac Safari  → Apple Maps (maps:// on iOS, https://maps.apple.com on desktop)
 * - Everything else   → Google Maps search
 *
 * Attempts geocoding first for a precise coordinates URL.
 * Falls back to a search-by-name URL when geocoding fails or returns nothing.
 */
export async function openVenueInMaps(venueName: string, city: string): Promise<void> {
  const apple = isAppleMapsPreferred();
  const ios = isIOS();
  const query = city ? `${venueName} ${city}` : venueName;

  try {
    const result = await geocodeVenue(venueName, city);

    if (result) {
      const url = apple
        ? generateAppleMapsURL([result.lat, result.lng], venueName)
        : generateGoogleMapsURL([result.lat, result.lng], venueName);
      openMapsUrl(url);
      return;
    }
  } catch {
    // fall through to search fallback
  }

  // Fallback: open a search URL without coordinates
  const encodedQuery = encodeURIComponent(query);
  const fallbackUrl = apple
    ? (ios
        ? `maps://?q=${encodedQuery}`
        : `https://maps.apple.com/?q=${encodedQuery}`)
    : `https://www.google.com/maps/search/?api=1&query=${encodedQuery}`;

  openMapsUrl(fallbackUrl);
}

/**
 * Mobile-safe venue open that works within a user-gesture context.
 *
 * Mobile browsers block window.open inside async callbacks (popup blocker).
 * This function opens the window synchronously with a Google Maps search URL,
 * then async-upgrades it to a precise coordinates URL after geocoding.
 *
 * Call this directly from an onClick handler (not inside a promise chain).
 */
export function openVenueInMapsSync(venueName: string, city: string): void {
  const apple = isAppleMapsPreferred();
  const ios = isIOS();
  const query = city ? `${venueName} ${city}` : venueName;
  const encodedQuery = encodeURIComponent(query);

  // Build the synchronous fallback URL (no geocoding needed).
  const fallbackUrl = apple
    ? (ios ? `maps://?q=${encodedQuery}` : `https://maps.apple.com/?q=${encodedQuery}`)
    : `https://www.google.com/maps/search/?api=1&query=${encodedQuery}`;

  // Open synchronously inside the user gesture — this is allowed by all browsers.
  const win = window.open(fallbackUrl, '_blank', 'noopener,noreferrer');

  // Async-upgrade: geocode and navigate the already-open tab to a precise URL.
  if (win) {
    geocodeVenue(venueName, city)
      .then((result) => {
        if (result && !win.closed) {
          const preciseUrl = apple
            ? generateAppleMapsURL([result.lat, result.lng], venueName)
            : generateGoogleMapsURL([result.lat, result.lng], venueName);
          // On iOS, Apple Maps deep link must be opened fresh; close the fallback tab.
          if (apple && ios) {
            window.open(preciseUrl, '_blank', 'noopener,noreferrer');
            win.close();
          } else {
            win.location.href = preciseUrl;
          }
        }
      })
      .catch(() => { /* keep fallback tab open */ });
  }
}
