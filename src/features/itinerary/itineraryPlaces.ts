/**
 * Pulls the venues out of a saved itinerary so the trip can be shown on a
 * map (content review item 5).
 *
 * The planner links every named place as [Display](mapbox:Venue%20Name|City)
 * (see api/lib/prompts.ts) and writes one "## Day N — ..." header per day,
 * so the venues and their days can be read straight from the markdown: no
 * extra model call, and it works for every itinerary saved so far.
 */

export interface TripPlace {
  /** Stable key: lowercased venue name. */
  key: string;
  /** Text shown in the itinerary link. */
  label: string;
  /** Venue name as the planner wrote it for geocoding. */
  venue: string;
  /** Nearest city/town from the link, used as a geocoding hint. */
  city: string;
  /** Day the place first appears on (1-based). 0 = before the first day header. */
  day: number;
  /** The itinerary line it came from, without markdown, for context. */
  context: string;
}

const LINK_RE = /\[([^\]]+)\]\(mapbox:([^)|]+)\|([^)]+)\)/g;
// "## Day 2 — Friday", "### Day 3:", "📅 Day 1 — Monday", "**Day 4**"
const DAY_RE = /^\s*(?:#{1,4}\s*)?(?:[*_]{1,2})?\s*(?:📅\s*)?Day\s+(\d{1,2})\b/i;

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function plainLine(line: string): string {
  return line
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/^\s*(?:[-•]\s*)+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Venues in order of first appearance, each with the day it first appears on. */
export function parseTripPlaces(markdown: string): TripPlace[] {
  const out: TripPlace[] = [];
  const seen = new Set<string>();
  let day = 0;

  for (const line of markdown.split('\n')) {
    const dm = line.match(DAY_RE);
    if (dm) day = Number(dm[1]);

    for (const m of line.matchAll(LINK_RE)) {
      const label = m[1].trim();
      const venue = safeDecode(m[2]).trim();
      const city = safeDecode(m[3]).trim();
      if (!venue) continue;
      const key = venue.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, label, venue, city, day, context: plainLine(line).slice(0, 220) });
    }
  }
  return out;
}

/** Days that have at least one place, ascending. */
export function tripDays(places: Pick<TripPlace, 'day'>[]): number[] {
  return [...new Set(places.map((p) => p.day))].sort((a, b) => a - b);
}

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
