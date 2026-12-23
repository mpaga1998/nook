/**
 * B2: Community pins injection for itinerary grounding.
 *
 * Queries the Supabase `pins` table for community-submitted spots within
 * ~15 km of each trip location. These are injected into the prompt tagged
 * as "💎 From nook travelers" so the model can weave real community
 * recommendations into the generated itinerary.
 *
 * This is the app's unique angle: no other AI itinerary tool can say
 * "your fellow travelers recommend this specific noodle stall in Osh."
 *
 * Uses a bounding-box filter (no PostGIS required). The service-role
 * Supabase client already in supabaseServer.ts bypasses RLS for this read.
 * All failures are best-effort — if Supabase is unavailable, generation
 * proceeds without community context.
 */

import { initSupabase } from './supabaseServer.js';
import { logger } from './log.js';

/** ~0.135 degrees ≈ 15 km at mid-latitudes. */
const BBOX_DEGREES = 0.135;

/** Most pins to pass to the prompt across all locations: places to eat, which every trip needs, and the rest. */
const MAX_FOOD_PINS = 12;
const MAX_OTHER_PINS = 12;
const FOOD = ['food', 'cafe'];
const OTHER = ['sight', 'nightlife', 'shop', 'beach', 'nature', 'viewpoint', 'stay', 'other'];

/** Map from user interest strings to pin category values. */
const INTEREST_TO_CATEGORY: Record<string, string[]> = {
  'food': ['food', 'cafe'],
  'food & dining': ['food', 'cafe'],
  'coffee': ['cafe'],
  'nightlife': ['nightlife'],
  'sightseeing': ['sight'],
  'sights': ['sight'],
  'shopping': ['shop'],
  'beach': ['beach'],
  'nature': ['nature', 'viewpoint', 'other'],
  'adventure': ['nature', 'viewpoint', 'other'],
  'views': ['viewpoint'],
  'culture': ['sight', 'other'],
  'art': ['sight', 'other'],
  'history': ['sight', 'other'],
};

export interface CommunityPin {
  id: string;
  name: string;
  category: string;
  location: string; // city/area label
  contributor?: string; // createdByLabel if traveler
  lat: number;
  lng: number;
}

export interface CommunityPinsContext {
  pins: CommunityPin[];
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface LatLng { lat: number; lng: number }

/**
 * Derive the categories to filter by from the user's interests array.
 * Returns undefined (= all categories) if no mapping is found.
 */
function resolveCategories(interests?: string[]): string[] | undefined {
  if (!interests?.length) return undefined;
  const cats = new Set<string>();
  for (const interest of interests) {
    const mapped = INTEREST_TO_CATEGORY[interest.toLowerCase()];
    if (mapped) mapped.forEach((c) => cats.add(c));
  }
  return cats.size > 0 ? Array.from(cats) : undefined;
}

/**
 * Query pins within a bounding box around a point.
 * Returns up to `limit` pins ordered by likes + bookmarks descending.
 */
export async function queryPinsNear(
  point: LatLng,
  categories: string[],
  limit: number
): Promise<CommunityPin[]> {
  try {
    const supabase = initSupabase();

    const { data, error } = await supabase
      .from('pins')
      .select('id, title, category, lat, lng, bookmark_count, profiles!created_by(username, role, hostel_name)')
      .eq('is_hidden', false)
      .gte('lat', point.lat - BBOX_DEGREES)
      .lte('lat', point.lat + BBOX_DEGREES)
      .gte('lng', point.lng - BBOX_DEGREES)
      .lte('lng', point.lng + BBOX_DEGREES)
      .order('bookmark_count', { ascending: false })
      .in('category', categories)
      .limit(limit);
    if (error) {
      logger.warn({ err: error.message }, 'communityPins: Supabase query error');
      return [];
    }

    const rows = data ?? [];

    return rows.map((row) => {
      const profile = row.profiles;
      const isHostel = profile?.role === 'hostel';
      const contributorLabel = isHostel
        ? undefined // don't attribute to hostels
        : profile?.username ?? undefined;
      return {
        id: row.id,
        name: row.title,
        category: row.category,
        location: '',
        contributor: contributorLabel,
        lat: row.lat,
        lng: row.lng,
      };
    });
  } catch (err) {
    logger.warn({ err }, 'communityPins: Unexpected error');
    return [];
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Fetch community pins near each trip location from the Supabase `pins` table.
 *
 * Requires pre-geocoded coordinates for each location (reuse results from
 * placesContext geocoding where possible). Locations that fail to geocode
 * are silently skipped.
 *
 * `geocodedLocations` is a map of { locationString → { lat, lng } }.
 */
export async function fetchCommunityPins(
  geocodedLocations: Map<string, LatLng>,
  interests?: string[]
): Promise<CommunityPinsContext> {
  if (!geocodedLocations.size) return { pins: [] };

  const wanted = resolveCategories(interests);
  const other = OTHER.filter((c) => !wanted || wanted.includes(c));
  const kinds = [
    { categories: FOOD, max: MAX_FOOD_PINS },
    ...(other.length > 0 ? [{ categories: other, max: MAX_OTHER_PINS }] : []),
  ];

  const allPins: CommunityPin[] = [];
  const seen = new Set<string>(); // deduplicate by lowercase name

  for (const { categories, max } of kinds) {
    // Divide the budget evenly across locations (at least 1 per location)
    const perLocation = Math.max(1, Math.floor(max / geocodedLocations.size));
    const found = await Promise.all([...geocodedLocations].map(async ([label, coords]) =>
      (await queryPinsNear(coords, categories, perLocation)).map((pin) => ({ ...pin, location: label.split(',')[0].trim() }))));
    for (const pin of found.flat().slice(0, max)) {
      const key = pin.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      allPins.push(pin);
    }
  }

  return { pins: allPins };
}

/**
 * Render the community pins context as a prompt-ready markdown block.
 * Returns empty string if no pins were found.
 */
export function renderCommunityPinsContext(ctx: CommunityPinsContext): string {
  if (!ctx.pins.length) return '';

  const lines: string[] = [
    '**💎 nook community picks — weave 1–2 per day; preserve the exact names:**',
    'For lunch, dinner and coffee, choose a food or cafe pick from here before any other place, when one is near the day\'s route.',
  ];

  for (const pin of ctx.pins) {
    const contributor = pin.contributor ? ` — shared by ${pin.contributor}` : ' — shared by a traveler';
    lines.push(`- "${pin.name}" (${pin.category}, ${pin.location})${contributor}`);
  }

  lines.push(
    '',
    '> When including a community pin, use the exact name above: nook marks it as a traveler recommendation.'
  );

  return lines.join('\n') + '\n';
}
