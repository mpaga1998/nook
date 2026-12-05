import type { Pin } from "../pins/pinTypes";

const MAX_PIN_MATCHES = 4;

/** Pins whose title matches the query, best (starts-with, most saved) first. */
export function matchPins(pins: Pin[], query: string, max = MAX_PIN_MATCHES): Pin[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  return pins
    .filter((p) => p.title.toLowerCase().includes(q))
    .sort((a, b) => {
      const as = a.title.toLowerCase().startsWith(q) ? 0 : 1;
      const bs = b.title.toLowerCase().startsWith(q) ? 0 : 1;
      return as - bs || b.bookmarkCount - a.bookmarkCount || b.likesCount - a.likesCount;
    })
    .slice(0, max);
}

/** Pins inside the map's current view, most saved first. */
export function pinsInView(
  pins: Pin[],
  bounds: { west: number; south: number; east: number; north: number } | null
): Pin[] {
  if (!bounds) return [];
  return pins
    .filter((p) => p.lat >= bounds.south && p.lat <= bounds.north && p.lng >= bounds.west && p.lng <= bounds.east)
    .sort((a, b) => b.bookmarkCount - a.bookmarkCount || b.likesCount - a.likesCount || a.title.localeCompare(b.title));
}
